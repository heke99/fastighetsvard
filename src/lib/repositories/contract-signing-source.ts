import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type SigningAsset = { name: string; key: string; sha256: string };
type SigningSource = {
  versionId: string;
  versionNumber: number;
  documentHash: string;
  assets: SigningAsset[];
  canSign: boolean;
};

const sourceBucket = "contract-drafts";
export const MAX_SIGNING_SOURCE_BYTES = 4 * 1024 * 1024;
const safeId = /^[a-zA-Z0-9_-]+$/;
const pdfKey = /^[a-f0-9-]{36}\.pdf$/;

export async function getCurrentSigningSource(contractId: string) {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("current_contract_signing_source", { p_contract_id: contractId });
  if (error) throw new Error("Avtalsversionen kunde inte hämtas.");
  return data as SigningSource | null;
}

export async function readCurrentSigningAsset(input: {
  organizationId: string; contractId: string; versionId: string; index: number;
}) {
  const { organizationId, contractId, versionId, index } = input;
  const source = await getCurrentSigningSource(contractId);
  if (source?.versionId !== versionId) return null;
  return readBoundSigningAsset(organizationId, contractId, source.assets[index]);
}

async function readBoundSigningAsset(organizationId: string, contractId: string, asset: SigningAsset | undefined) {
  if (!asset || !safeId.test(organizationId) || !safeId.test(contractId)) return null;
  const [assetOrg, assetContract, filename, extra] = asset.key.split("/");
  if (assetOrg !== organizationId || assetContract !== contractId || !pdfKey.test(filename ?? "") || extra !== undefined) return null;

  const { data } = await createAdminClient().storage.from(sourceBucket).download(asset.key);
  if (!data || data.size > MAX_SIGNING_SOURCE_BYTES) return null;
  const digest = createHash("sha256").update(Buffer.from(await data.arrayBuffer())).digest("hex");
  return digest === asset.sha256 ? { name: asset.name, file: data } : null;
}

export async function getAdminSigningSource(organizationId: string, contractId: string) {
  const admin = createAdminClient();
  const { data: contract } = await admin.from("Contract").select("id,contractNumber,status,landlordCountersignedAt")
    .eq("organizationId", organizationId).eq("id", contractId).maybeSingle();
  if (!contract) return null;
  const { data: version } = await admin.from("ContractVersion").select("id,versionNumber,sourceAssets")
    .eq("contractId", contractId).order("versionNumber", { ascending: false }).limit(1).maybeSingle();
  const { data: parties, error: partyError } = await admin.from("ContractParty").select("id,personId,role,signedAt,requiredSignature").eq("contractId", contract.id).order("id");
  if (partyError) throw new Error("Avtalets signatärer kunde inte hämtas.");
  const personIds = [...new Set((parties ?? []).map(party => party.personId))];
  const people = personIds.length ? await admin.from("Person").select("id,firstName,lastName,protectedIdentity").eq("organizationId", organizationId).in("id", personIds) : { data: [], error: null };
  if (people.error) throw new Error("Avtalets signatärer kunde inte hämtas.");
  const persons = new Map((people.data ?? []).map(person => [person.id, person.protectedIdentity ? { firstName: "Skyddad", lastName: "person" } : { firstName: person.firstName, lastName: person.lastName }] as const));
  return { contract, versionId: version?.id, versionNumber: version?.versionNumber, assets: (version?.sourceAssets as SigningAsset[] | null) ?? [], parties: (parties ?? []).map(({ personId, ...party }) => ({ ...party, person: persons.get(personId) ?? null })) };
}

export async function getAdminSigningDeadline(organizationId: string, contractId: string, versionId: string) {
  const { data, error } = await createAdminClient().from("SigningSession").select("expiresAt")
    .eq("organizationId", organizationId).eq("contractId", contractId).eq("contractVersionId", versionId)
    .in("status", ["OPEN", "EXPIRED"]).order("expiresAt", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error("Signeringsfristen kunde inte hämtas.");
  return data?.expiresAt ?? null;
}

export async function readAdminSigningAsset(organizationId: string, contractId: string, versionId: string, index: number) {
  const source = await getAdminSigningSource(organizationId, contractId);
  return source?.versionId === versionId ? readBoundSigningAsset(organizationId, contractId, source.assets[index]) : null;
}

export async function publishSigningSource(input: {
  organizationId: string; contractId: string; userId: string; files: File[];
}) {
  const { organizationId, contractId, userId, files } = input;
  if (!safeId.test(organizationId) || !safeId.test(contractId)) throw new Error("Avtalet hittades inte.");
  if (files.length < 1 || files.length > 5 || files.reduce((sum, file) => sum + file.size, 0) > MAX_SIGNING_SOURCE_BYTES) {
    throw new Error("Välj en avtalsfil och högst fyra bilagor på totalt högst 4 MB.");
  }

  const validated = await Promise.all(files.map(async (file) => {
    const bytes = Buffer.from(await file.arrayBuffer());
    const header = bytes.subarray(0, 10).toString("latin1");
    const tail = bytes.subarray(-1024).toString("latin1");
    if (file.type !== "application/pdf" ||
        !/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/u.test(header) ||
        !/(?:^|[\r\n])%%EOF[\x00\t\n\f\r ]*$/u.test(tail)) {
      throw new Error("Avtalet och bilagorna måste vara PDF-filer.");
    }
    const name = file.name.replace(/[^\p{L}\p{N} ._-]/gu, "_").trim().slice(0, 180) || "avtal.pdf";
    return {
      bytes,
      name,
      key: `${organizationId}/${contractId}/${randomUUID()}.pdf`,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
  }));

  const admin = createAdminClient();
  const { data: contract, error: contractError } = await admin.from("Contract").select("id")
    .eq("organizationId", organizationId).eq("id", contractId).maybeSingle();
  if (contractError || !contract) throw new Error("Avtalet hittades inte.");

  const storage = admin.storage.from(sourceBucket);
  const uploaded: SigningAsset[] = [];
  for (const { bytes, ...asset } of validated) {
    const { error } = await storage.upload(asset.key, bytes, { contentType: "application/pdf", upsert: false });
    if (error) {
      if (uploaded.length) await storage.remove(uploaded.map(({ key }) => key));
      throw new Error("Avtalsfilen eller en bilaga kunde inte sparas.");
    }
    uploaded.push(asset);
  }
  const { error } = await admin.rpc("publish_contract_signing_source", {
    p_organization_id: organizationId,
    p_contract_id: contractId,
    p_actor_user_id: userId,
    p_assets: uploaded,
  });
  if (error) {
    // Preserve a potentially committed immutable source on ambiguous transport errors.
    if (error.code === "22023" || error.code === "55000" || error.code === "P0001" ||
        error.code === "P0002" || error.code === "42501" || error.code === "55P03" || error.code === "23P01") {
      await storage.remove(uploaded.map(({ key }) => key));
    }
    throw new Error("Avtalet kunde inte skickas. Kontrollera att det är godkänt, saknar tidigare signaturer och att hyresgästen finns som avtalspart.");
  }
}

export async function finalizeSigningSource(organizationId: string, contractId: string, expectedVersionId: string) {
  if (!safeId.test(organizationId) || !safeId.test(contractId)) throw new Error("Avtalet hittades inte.");
  const admin = createAdminClient();
  const { data: contract } = await admin.from("Contract").select("id,status,landlordCountersignedAt")
    .eq("organizationId", organizationId).eq("id", contractId).maybeSingle();
  if (contract?.status !== "SIGNED" || contract.landlordCountersignedAt) {
    throw new Error("Avtalet kan inte kontrasigneras i sitt nuvarande läge.");
  }
  const { data: version } = await admin.from("ContractVersion").select("id,sourceAssets")
    .eq("contractId", contractId).order("versionNumber", { ascending: false }).limit(1).maybeSingle();
  const assets = version?.sourceAssets as SigningAsset[] | null;
  if (!version || version.id !== expectedVersionId || !safeId.test(version.id) ||
      !Array.isArray(assets) || assets.length < 1 || assets.length > 5) {
    throw new Error("Avtalsversionen har ändrats eller saknar verifierbart signeringsunderlag. Ladda om sidan.");
  }
  const verified = await Promise.all(assets.map(asset => readBoundSigningAsset(organizationId, contractId, asset)));
  if (verified.some(asset => !asset) ||
      verified.reduce((size, asset) => size + (asset?.file.size ?? 0), 0) > MAX_SIGNING_SOURCE_BYTES) {
    throw new Error("En avtalsfil eller bilaga saknas eller stämmer inte med signeringsunderlaget.");
  }
  const primary = assets[0];
  const bytes = Buffer.from(await verified[0]!.file.arrayBuffer());

  const destination = admin.storage.from("signed-contracts");
  const key = `${organizationId}/${contractId}/${version.id}.pdf`;
  const { error: storageError } = await destination.upload(key, bytes, { contentType: "application/pdf", upsert: false });
  if (storageError) {
    const { data: existing } = await destination.download(key);
    if (!existing || existing.size !== bytes.length ||
        createHash("sha256").update(Buffer.from(await existing.arrayBuffer())).digest("hex") !== primary.sha256) {
      throw new Error("Slutfilen kunde inte verifieras i lagringen.");
    }
  }
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("finalize_contract_signing_source", {
    p_contract_id: contractId,
    p_version_id: version.id,
  });
  if (error) throw new Error("Kontrasigneringen kunde inte registreras. Kontrollera att signaturerna gäller den aktuella avtalsversionen.");
}
