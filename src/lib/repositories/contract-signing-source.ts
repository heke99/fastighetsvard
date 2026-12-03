import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { MAX_SIGNING_SOURCE_BYTES, validateSigningPdf } from "@/lib/signing-pdf";

export type SigningAsset = { name: string; key: string; sha256: string };
type SigningSource = {
  versionId: string;
  versionNumber: number;
  documentHash: string;
  assets: SigningAsset[];
  canSign: boolean;
};

const sourceBucket = "contract-drafts";
export { MAX_SIGNING_SOURCE_BYTES } from "@/lib/signing-pdf";
const safeId = /^[a-zA-Z0-9_-]+$/;
const pdfKey = /^[a-f0-9-]{36}\.pdf$/;

export const getCurrentSigningSource = cache(async (contractId: string) => {
  const supabase = await createServerSupabaseClient();
  const params = { p_contract_id: contractId };
  let result = await supabase.rpc("current_contract_signing_source", params);
  // This read-only RPC uses POST, which PostgREST's client does not retry.
  if (result.error && [0, 502, 503, 504].includes(result.status)) {
    result = await supabase.rpc("current_contract_signing_source", params);
  }
  if (result.error) {
    console.error("FaddeBo contract signing source read failed", { status: result.status, code: result.error.code });
    throw new Error("Avtalsversionen kunde inte hämtas.");
  }
  return result.data as SigningSource | null;
});

export async function readCurrentSigningAsset(input: {
  organizationId: string; contractId: string; versionId: string; index: number;
}) {
  const { organizationId, contractId, versionId, index } = input;
  const source = await getCurrentSigningSource(contractId);
  if (source?.versionId !== versionId) return null;
  return readBoundSigningAsset(organizationId, contractId, source.assets[index]);
}

async function downloadSigningAsset(bucket: string, key: string, maxBytes = MAX_SIGNING_SOURCE_BYTES) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    const { data } = await createAdminClient().storage.from(bucket)
      .download(key, {}, { signal: controller.signal }).asStream();
    if (!data) return null;
    reader = data.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let length = 0;
    while (true) {
      const { done, value } = await reader!.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) return null;
      chunks.push(new Uint8Array(value));
    }
    // These buckets accept PDFs only. Upload MIME is checked before publishing;
    // the parser independently verifies the actual bounded bytes on finalization.
    return length > 0 ? new Blob(chunks, { type: "application/pdf" }) : null;
  } catch {
    return null;
  } finally {
    controller.abort();
    clearTimeout(timeout);
    await reader?.cancel().catch(() => {});
    reader?.releaseLock();
  }
}

async function readBoundSigningAsset(organizationId: string, contractId: string, asset: SigningAsset | undefined,
  maxBytes = MAX_SIGNING_SOURCE_BYTES) {
  if (!asset || typeof asset.key !== "string" || typeof asset.name !== "string" ||
      !/^[a-f0-9]{64}$/.test(asset.sha256) || !safeId.test(organizationId) || !safeId.test(contractId)) return null;
  const [assetOrg, assetContract, filename, extra] = asset.key.split("/");
  if (assetOrg !== organizationId || assetContract !== contractId || !pdfKey.test(filename ?? "") || extra !== undefined) return null;

  const data = await downloadSigningAsset(sourceBucket, asset.key, maxBytes);
  if (!data) return null;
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

  const validated: Array<SigningAsset & { bytes: Buffer }> = [];
  // Validate the entire package before the first upload or state-changing RPC.
  // Sequential parsing also bounds per-request parser memory to one subprocess.
  for (const file of files) {
    const bytes = Buffer.from(await file.arrayBuffer());
    await validateSigningPdf(bytes, file.type, file.name);
    const name = file.name.replace(/[^\p{L}\p{N} ._-]/gu, "_").trim().slice(0, 180) || "avtal.pdf";
    validated.push({
      bytes,
      name,
      key: `${organizationId}/${contractId}/${randomUUID()}.pdf`,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    });
  }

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
  for (const asset of uploaded) {
    if (!await readBoundSigningAsset(organizationId, contractId, asset)) {
      // Publication has not been attempted, so none of these new random keys
      // can be part of a committed version yet.
      await storage.remove(uploaded.map(({ key }) => key));
      throw new Error(`${asset.name}: den sparade PDF-filen kunde inte verifieras. Det tidigare underlaget är oförändrat.`);
    }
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
  const { data: contract, error: contractError } = await admin.from("Contract").select("id,status,landlordCountersignedAt")
    .eq("organizationId", organizationId).eq("id", contractId).maybeSingle();
  if (contractError || !contract || (contract.status !== "SIGNED" && !contract.landlordCountersignedAt)) {
    throw new Error("Avtalet kan inte kontrasigneras i sitt nuvarande läge.");
  }
  const { data: version, error: versionError } = await admin.from("ContractVersion").select("id,documentHash,sourceAssets")
    .eq("contractId", contractId).order("versionNumber", { ascending: false }).limit(1).maybeSingle();
  const assets = version?.sourceAssets as SigningAsset[] | null;
  if (versionError || !version || version.id !== expectedVersionId || !safeId.test(version.id) ||
      typeof version.documentHash !== "string" || !/^[a-f0-9]{64}$/i.test(version.documentHash) ||
      !Array.isArray(assets) || assets.length < 1 || assets.length > 5 ||
      assets.some(asset => !asset || typeof asset.key !== "string") || new Set(assets.map(asset => asset.key)).size !== assets.length) {
    throw new Error("Avtalsversionen har ändrats eller saknar verifierbart signeringsunderlag. Ladda om sidan.");
  }
  const verified: Array<{ name: string; file: Blob }> = [];
  let remaining = MAX_SIGNING_SOURCE_BYTES;
  for (const asset of assets) {
    const file = remaining > 0 ? await readBoundSigningAsset(organizationId, contractId, asset, remaining) : null;
    if (!file) throw new Error("En avtalsfil eller bilaga saknas eller stämmer inte med signeringsunderlaget.");
    remaining -= file.file.size;
    verified.push(file);
  }
  // Parse every file before writing any destination file. In particular, an
  // invalid attachment must never result in a new countersignature.
  const files: Array<{ name: string; key: string; sha256: string; sizeBytes: number; bytes: Buffer }> = [];
  for (const [index, asset] of verified.entries()) {
    const bytes = Buffer.from(await asset.file.arrayBuffer());
    await validateSigningPdf(bytes, asset.file.type, asset.name);
    files.push({
      name: assets[index].name,
      key: `${organizationId}/${contractId}/${version.id}${index ? `-${index}` : ""}.pdf`,
      sha256: assets[index].sha256,
      sizeBytes: bytes.length,
      bytes,
    });
  }
  const destination = admin.storage.from("signed-contracts");
  for (const file of files) {
    // A lost upload response may have committed. Read-back decides whether
    // this attempt is safe to continue; never overwrite an existing object.
    await destination.upload(file.key, file.bytes, { contentType: "application/pdf", upsert: false }).catch(() => null);
    const stored = await downloadSigningAsset("signed-contracts", file.key, file.sizeBytes);
    if (!stored || stored.size !== file.sizeBytes ||
        createHash("sha256").update(Buffer.from(await stored.arrayBuffer())).digest("hex") !== file.sha256) {
      throw new Error(`${file.name}: slutfilen kunde inte verifieras. Tidigare signaturer är bevarade; försök igen.`);
    }
  }
  // Only the server may attest byte verification. The database binds it to
  // the immutable manifest and exact Storage object IDs, then the ordinary
  // authenticated RPC performs authorization and atomic countersigning.
  const { error: packageError } = await admin.rpc("prepare_contract_signing_package", {
    p_organization_id: organizationId, p_contract_id: contractId, p_version_id: version.id,
    p_document_hash: version.documentHash,
    p_assets: files.map(({ bytes: _bytes, ...asset }) => asset),
  });
  if (packageError) throw new Error("Dokumentpaketet kunde inte låsas till avtalsversionen. Signaturerna är bevarade; ladda om och försök igen.");
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("finalize_contract_signing_source", {
    p_contract_id: contractId,
    p_version_id: version.id,
  });
  if (error) throw new Error("Kontrasigneringen kunde inte registreras. Kontrollera att signaturerna gäller den aktuella avtalsversionen.");
}

export async function getMySigningEvidence(organizationId: string, contractId: string, versionId: string) {
  if (![organizationId, contractId, versionId].every(id => safeId.test(id))) return null;
  const source = await getCurrentSigningSource(contractId);
  if (source?.versionId !== versionId) return null;
  const supabase = await createServerSupabaseClient();
  // The EvidenceReport RLS permits only the contract's parties (or authorized
  // staff). No service-role read is used for tenant proof downloads.
  const { data, error } = await supabase.from("EvidenceReport").select("report")
    .eq("organizationId", organizationId).eq("contractId", contractId).eq("contractVersionId", versionId)
    .order("createdAt", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error("Signeringsbeviset kunde inte hämtas.");
  return data?.report ?? null;
}
