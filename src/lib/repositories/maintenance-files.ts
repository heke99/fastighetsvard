import "server-only";
import { reserveMaintenanceUpload, cleanupMaintenanceUploads } from "./maintenance-upload-recovery";
import { validateListingImage } from "@/lib/listing-image-variants";
import { createHash, randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

import { hmacSha256, safeEqual } from "@/lib/crypto";
import { getSupabaseSecretKey } from "@/lib/supabase/env";
import { detectImageMimeType } from "@/lib/repositories/listing-media";
import {
  MAINTENANCE_FILE_EXTENSIONS,
  MAINTENANCE_STAGING_BUCKET,
  MAX_MAINTENANCE_FILES,
  maintenanceUploadFile,
  type MaintenanceUploadFile,
} from "@/lib/maintenance-upload";

const BUCKET = "maintenance-files";

type UploadScope = { organizationId: string; personId: string; operationId: string; requestId?: string };
type UploadClaim = UploadScope & MaintenanceUploadFile & {
  objectId: string;
  slot: number;
  expiresAt: number;
};

function signClaim(claim: UploadClaim) {
  const body = Buffer.from(JSON.stringify(claim)).toString("base64url");
  return `${body}.${hmacSha256(getSupabaseSecretKey(), `maintenance-upload:${body}`)}`;
}

function readClaim(token: string, scope: UploadScope): UploadClaim | null {
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra !== undefined) return null;
  if (!safeEqual(signature, hmacSha256(getSupabaseSecretKey(), `maintenance-upload:${body}`))) return null;
  try {
    const claim = JSON.parse(Buffer.from(body, "base64url").toString()) as UploadClaim;
    return claim.organizationId === scope.organizationId && claim.personId === scope.personId
      && claim.operationId === scope.operationId && claim.expiresAt > Date.now()
      && (!claim.requestId || claim.requestId === scope.requestId)
      && Number.isInteger(claim.slot) && claim.slot >= 0 && claim.slot < MAX_MAINTENANCE_FILES
      && maintenanceUploadFile.safeParse(claim).success ? claim : null;
  } catch { return null; }
}

export async function cleanupMaintenanceStaging() {
  const staging = createAdminClient().storage.from(MAINTENANCE_STAGING_BUCKET);
  const batchSize = 100;
  const maxBatches = 5;
  const cutoff = Date.now() - 3 * 3_600_000;
  let removed = 0;

  for (let batch = 0; batch < maxBatches; batch += 1) {
    const { data: oldest, error: listError } = await staging.list("", {
      limit: batchSize, sortBy: { column: "created_at", order: "asc" },
    });
    if (listError) throw new Error("Bilagestädning kunde inte läsa lagringen.");
    const expired = (oldest ?? [])
      .filter(file => file.id && Date.parse(file.created_at ?? "") < cutoff)
      .map(file => file.name);
    if (expired.length === 0) break;

    const { data: deleted, error } = await staging.remove(expired);
    if (error) throw new Error("Bilagestädning kunde inte ta bort filer.");
    removed += deleted?.length ?? 0;
    if (expired.length < batchSize || !deleted?.length) break;
  }
  await cleanupMaintenanceUploads();
  return { removed };
}

export async function prepareMaintenanceUploads(scope: UploadScope, files: MaintenanceUploadFile[], slots?: number[]) {
  if (files.length > MAX_MAINTENANCE_FILES || (slots && (slots.length !== files.length
    || new Set(slots).size !== slots.length || slots.some(slot => !Number.isInteger(slot) || slot < 0 || slot >= MAX_MAINTENANCE_FILES)))) {
    throw new Error("Bilageurvalet är ogiltigt.");
  }
  const staging = createAdminClient().storage.from(MAINTENANCE_STAGING_BUCKET);
  return Promise.all(files.map(async (file, index) => {
    const slot = slots?.[index] ?? index;
    const objectId = randomUUID();
    const { data, error } = await staging.createSignedUploadUrl(objectId, { upsert: false });
    if (error || !data) return null;
    const claim = signClaim({ ...scope, ...file, objectId, slot, expiresAt: Date.now() + 7_200_000 });
    return { path: objectId, token: data.token, claim, slot };
  }));
}

/** Existing immutable attachment IDs reserve the five resident upload slots. */
export async function getMaintenanceUploadTarget(organizationId: string, personId: string, requestId: string) {
  const admin = createAdminClient();
  const { data: request, error } = await admin.from("MaintenanceRequest").select("id,propertyId,unitId")
    .eq("organizationId", organizationId).eq("personId", personId).eq("id", requestId).maybeSingle();
  if (error) throw new Error("Felanmälan kunde inte hämtas. Försök igen.");
  if (!request?.propertyId) return null;
  const documents = await admin.from("Document").select("id,sha256")
    .eq("organizationId", organizationId).eq("personId", personId).eq("maintenanceRequestId", requestId);
  if (documents.error) throw new Error("Bilagorna kunde inte hämtas. Försök igen.");
  return { ...request, documents: (documents.data ?? []) as { id: string; sha256: string | null }[] };
}

export async function finalizeMaintenanceUploads(input: UploadScope & {
  requestId: string;
  uploadedByUserId: string;
  unitId?: string;
  propertyId: string;
  claims: string[];
  requireRequestBinding?: boolean;
}): Promise<{ uploaded: number; failed: number; uploadedSlots: number[] }> {
  const admin = createAdminClient();
  const { data: request, error: requestError } = await admin.from("MaintenanceRequest")
    .select("id,propertyId,unitId")
    .eq("id", input.requestId)
    .eq("organizationId", input.organizationId)
    .eq("personId", input.personId)
    .maybeSingle();
  if (requestError || !request || request.propertyId !== input.propertyId
    || request.unitId !== (input.unitId ?? null)) {
    throw new Error("Felanmälan kunde inte verifieras för bilageuppladdning.");
  }
  const staging = admin.storage.from(MAINTENANCE_STAGING_BUCKET);
  const destination = admin.storage.from(BUCKET);
  let uploaded = 0;
  let failed = 0;
  const uploadedSlots: number[] = [];
  const slots = new Set<number>();

  for (const token of input.claims) {
    const claim = readClaim(token, input);
    if (!claim || (input.requireRequestBinding && claim.requestId !== input.requestId) || slots.has(claim.slot)) {
      failed += 1;
      continue;
    }
    slots.add(claim.slot);
    const documentId = `${input.requestId}-attachment-${claim.slot}`;
    const temporaryKey = claim.objectId;
    try {
      const { data: existing, error: existingError } = await admin.from("Document")
        .select("id,sha256,fileName,mimeType,sizeBytes").eq("id", documentId)
        .eq("organizationId", input.organizationId).eq("personId", input.personId)
        .eq("maintenanceRequestId", input.requestId).maybeSingle();
      if (existingError) throw existingError;
      if (existing && (claim.sha256 ? existing.sha256 !== claim.sha256
        : existing.fileName !== claim.name || existing.mimeType !== claim.type || Number(existing.sizeBytes) !== claim.size)) {
        throw new Error("Bilageplatsen används av en annan fil. Försök igen med det kvarvarande urvalet.");
      }
      if (!existing) {
        const { data, error } = await staging.download(temporaryKey);
        if (error || !data || data.size !== claim.size) throw new Error("Bilagan saknas eller har fel storlek.");
        const buffer = Buffer.from(await data.arrayBuffer());
        const detectedType = buffer.subarray(0, 5).toString("ascii") === "%PDF-"
          ? "application/pdf" : detectImageMimeType(buffer);
        if (detectedType !== claim.type) throw new Error("Bilagan har fel filtyp.");
        if (claim.type !== "application/pdf" && !await validateListingImage(buffer)) throw new Error("Bilden kunde inte läsas. Välj en annan fil.");
        const digest = createHash("sha256").update(buffer).digest("hex");
        if (claim.sha256 && digest !== claim.sha256) throw new Error("Bilagan har ändrats. Välj filen igen.");
        const storageKey = `${input.organizationId}/${input.personId}/${input.requestId}/${claim.slot}-${digest}.${MAINTENANCE_FILE_EXTENSIONS[claim.type]}`;
        await reserveMaintenanceUpload(storageKey);
        const { error: uploadError } = await destination.upload(storageKey, buffer, {
          contentType: claim.type, upsert: true,
        });
        if (uploadError) throw uploadError;
        const { data: document, error: documentError } = await admin.from("Document").upsert({
          id: documentId,
          organizationId: input.organizationId,
          type: "OTHER",
          title: `Bilaga till felanmälan: ${claim.name}`,
          fileName: claim.name,
          mimeType: claim.type,
          sizeBytes: claim.size,
          storageKey,
          storageBucket: BUCKET,
          sha256: digest,
          personId: input.personId,
          unitId: input.unitId ?? null,
          propertyId: input.propertyId,
          maintenanceRequestId: input.requestId,
          uploadedByUserId: input.uploadedByUserId,
        }, { onConflict: "id", ignoreDuplicates: true }).select("id").maybeSingle();
        if (documentError) throw documentError;
        if (!document) {
          const { data: winner, error: winnerError } = await admin.from("Document")
            .select("storageKey,sha256").eq("id", documentId).eq("organizationId", input.organizationId)
            .eq("personId", input.personId).eq("maintenanceRequestId", input.requestId).maybeSingle();
          if (winnerError || !winner) throw winnerError ?? new Error("Bilagan kunde inte verifieras.");
          // An unadopted key remains in the recovery queue for a fenced, reference-checked cleanup.
          if (winner.sha256 !== digest) throw new Error("En annan bilaga hann sparas på platsen. Försök igen.");
        }
      }
      uploaded += 1;
      uploadedSlots.push(claim.slot);
    } catch (error) {
      console.error("FaddeBo maintenance attachment finalization failed", error);
      failed += 1;
      continue;
    }
    const { error: cleanupError } = await staging.remove([temporaryKey]);
    if (cleanupError) console.error("FaddeBo maintenance staging cleanup failed", cleanupError);
  }

  return { uploaded, failed, uploadedSlots };
}

export async function signMaintenanceDocuments(
  documents: Array<Record<string, any>>,
  expiresInSeconds = 3600
): Promise<Array<Record<string, any>>> {
  const admin = createAdminClient();
  return Promise.all(
    documents.map(async (document) => {
      const { data, error } = await admin.storage
        .from(BUCKET)
        .createSignedUrl(String(document.storageKey), expiresInSeconds);
      return {
        ...document,
        signedUrl: error ? null : data.signedUrl,
      };
    })
  );
}
