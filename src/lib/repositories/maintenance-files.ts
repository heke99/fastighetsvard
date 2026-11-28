import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

import { hmacSha256, safeEqual } from "@/lib/crypto";
import { getSupabaseSecretKey } from "@/lib/supabase/env";
import { detectImageMimeType } from "@/lib/repositories/listing-media";
import {
  MAINTENANCE_FILE_EXTENSIONS,
  MAINTENANCE_STAGING_BUCKET,
  type MaintenanceUploadFile,
} from "@/lib/maintenance-upload";

const BUCKET = "maintenance-files";

type UploadScope = { organizationId: string; personId: string; operationId: string };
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
  const claim = JSON.parse(Buffer.from(body, "base64url").toString()) as UploadClaim;
  return claim.organizationId === scope.organizationId && claim.personId === scope.personId
    && claim.operationId === scope.operationId && claim.expiresAt > Date.now() ? claim : null;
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
  return { removed };
}

export async function prepareMaintenanceUploads(scope: UploadScope, files: MaintenanceUploadFile[]) {
  const staging = createAdminClient().storage.from(MAINTENANCE_STAGING_BUCKET);
  return Promise.all(files.map(async (file, slot) => {
    const objectId = randomUUID();
    const { data, error } = await staging.createSignedUploadUrl(objectId, { upsert: false });
    if (error || !data) return null;
    const claim = signClaim({ ...scope, ...file, objectId, slot, expiresAt: Date.now() + 7_200_000 });
    return { path: objectId, token: data.token, claim };
  }));
}

export async function finalizeMaintenanceUploads(input: UploadScope & {
  requestId: string;
  uploadedByUserId: string;
  unitId?: string;
  propertyId: string;
  claims: string[];
}): Promise<{ uploaded: number; failed: number }> {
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
  const slots = new Set<number>();

  for (const token of input.claims) {
    const claim = readClaim(token, input);
    if (!claim || slots.has(claim.slot)) {
      failed += 1;
      continue;
    }
    slots.add(claim.slot);
    const documentId = `${input.requestId}-attachment-${claim.slot}`;
    const temporaryKey = claim.objectId;
    try {
      const { data: existing, error: existingError } = await admin.from("Document")
        .select("id").eq("id", documentId).eq("maintenanceRequestId", input.requestId).maybeSingle();
      if (existingError) throw existingError;
      if (!existing) {
        const { data, error } = await staging.download(temporaryKey);
        if (error || !data || data.size !== claim.size) throw new Error("Bilagan saknas eller har fel storlek.");
        const buffer = Buffer.from(await data.arrayBuffer());
        const detectedType = buffer.subarray(0, 5).toString("ascii") === "%PDF-"
          ? "application/pdf" : detectImageMimeType(buffer);
        if (detectedType !== claim.type) throw new Error("Bilagan har fel filtyp.");
        const digest = createHash("sha256").update(buffer).digest("hex");
        const storageKey = `${input.organizationId}/${input.personId}/${input.requestId}/${claim.slot}-${digest}.${MAINTENANCE_FILE_EXTENSIONS[claim.type]}`;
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
            .select("storageKey").eq("id", documentId).maybeSingle();
          if (winnerError || !winner) throw winnerError ?? new Error("Bilagan kunde inte verifieras.");
          if (winner.storageKey !== storageKey) await destination.remove([storageKey]);
        }
      }
      uploaded += 1;
    } catch (error) {
      console.error("FaddeBo maintenance attachment finalization failed", error);
      failed += 1;
      continue;
    }
    const { error: cleanupError } = await staging.remove([temporaryKey]);
    if (cleanupError) console.error("FaddeBo maintenance staging cleanup failed", cleanupError);
  }

  return { uploaded, failed };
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
