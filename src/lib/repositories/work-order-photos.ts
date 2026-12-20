import "server-only";
import { reserveMaintenanceUpload } from "./maintenance-upload-recovery";
import { validateListingImage } from "@/lib/listing-image-variants";
import { createHash, randomUUID } from "node:crypto";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { isContractorAccount } from "@/lib/role-routing";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSupabaseSecretKey } from "@/lib/supabase/env";
import { hmacSha256, safeEqual } from "@/lib/crypto";
import { detectImageMimeType } from "@/lib/repositories/listing-media";
import { MAINTENANCE_STAGING_BUCKET } from "@/lib/maintenance-upload";
import { workspaceRecordId } from "@/lib/work-order-workspace";
import { WORK_ORDER_PHOTO_EXTENSIONS, WORK_ORDER_PHOTO_LIMIT, workOrderPhotoFile, type WorkOrderPhoto, type WorkOrderPhotoFile, type WorkOrderPhotoPhase } from "@/lib/work-order-photos";

const BUCKET = "maintenance-files";
const writable = new Set(["ACCEPTED", "BOOKED", "IN_PROGRESS", "DONE"]);
type Context = { organizationId: string; userId: string; supplierId: string; workOrderId: string };
type Claim = Context & WorkOrderPhotoFile & { phase: WorkOrderPhotoPhase; objectId: string; expiresAt: number };
const storageKey = (claim: Claim) => `${claim.organizationId}/work-orders/${claim.workOrderId}/${claim.phase.toLowerCase()}/${claim.sha256}.${WORK_ORDER_PHOTO_EXTENSIONS[claim.type]}`;

export async function getWorkOrderPhotoContext(workOrderId: string) {
  const user = await getCurrentUser();
  if (!user?.organizationId || !workspaceRecordId(workOrderId)) return null;
  const staff = hasPermission(user.permissions, "workorders", "read");
  const contractor = Boolean(user.supplierId && isContractorAccount(user.roleSlugs));
  if (!staff && !contractor) return null;
  let query = createAdminClient().from("WorkOrder").select("id,supplierId,status")
    .eq("organizationId", user.organizationId).eq("id", workOrderId);
  if (!staff) query = query.eq("supplierId", user.supplierId!);
  const { data: order, error } = await query.maybeSingle();
  if (error) throw new Error("Arbetsorderns bildbehörighet kunde inte kontrolleras.");
  if (!order) return null;
  const supplier = contractor ? await createAdminClient().from("Supplier").select("id")
    .eq("organizationId", user.organizationId).eq("id", user.supplierId!).eq("isActive", true).maybeSingle() : null;
  if (supplier?.error) throw new Error("Företagets behörighet kunde inte kontrolleras.");
  if (!staff && !supplier?.data) return null;
  const ownOrder = contractor && Boolean(supplier?.data) && order.supplierId === user.supplierId;
  return { organizationId: user.organizationId, userId: user.id, supplierId: user.supplierId ?? "", workOrderId,
    ownOrder, canUpload: ownOrder && writable.has(order.status), status: order.status };
}

export async function listWorkOrderPhotos(workOrderId: string): Promise<{ photos: WorkOrderPhoto[]; canUpload: boolean } | null> {
  const context = await getWorkOrderPhotoContext(workOrderId);
  if (!context) return null;
  const { data, error } = await createAdminClient().from("Document")
    .select("id,fileName,workOrderPhotoPhase,sizeBytes,createdAt")
    .eq("organizationId", context.organizationId).eq("workOrderId", workOrderId)
    .in("workOrderPhotoPhase", ["BEFORE", "AFTER"]).is("archivedAt", null)
    .order("createdAt").order("id").limit(WORK_ORDER_PHOTO_LIMIT * 2 + 1);
  if (error || (data?.length ?? 0) > WORK_ORDER_PHOTO_LIMIT * 2) throw new Error("Arbetsorderns bilder kunde inte läsas.");
  return { canUpload: context.canUpload, photos: (data ?? []).map(row => ({ id: row.id, fileName: row.fileName,
    phase: row.workOrderPhotoPhase as WorkOrderPhotoPhase, sizeBytes: row.sizeBytes, createdAt: row.createdAt })) };
}

function signClaim(claim: Claim) {
  const body = Buffer.from(JSON.stringify(claim)).toString("base64url");
  return `${body}.${hmacSha256(getSupabaseSecretKey(), `work-order-photo:${body}`)}`;
}
function readClaim(token: string, context: Context): Claim | null {
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra !== undefined || !safeEqual(signature, hmacSha256(getSupabaseSecretKey(), `work-order-photo:${body}`))) return null;
  try {
    const claim = JSON.parse(Buffer.from(body, "base64url").toString()) as Claim;
    return claim.organizationId === context.organizationId && claim.userId === context.userId
      && claim.supplierId === context.supplierId && claim.workOrderId === context.workOrderId
      && (claim.phase === "BEFORE" || claim.phase === "AFTER") && claim.expiresAt > Date.now()
      && /^[a-f0-9-]{36}$/.test(claim.objectId) && workOrderPhotoFile.safeParse(claim).success ? claim : null;
  } catch { return null; }
}

export async function prepareWorkOrderPhotos(workOrderId: string, phase: WorkOrderPhotoPhase, files: WorkOrderPhotoFile[]) {
  if (!Object.hasOwn(WORK_ORDER_PHOTO_EXTENSIONS, files[0]?.type ?? "") || !["BEFORE", "AFTER"].includes(phase)
    || !files.length || files.length > WORK_ORDER_PHOTO_LIMIT || files.some(file => !workOrderPhotoFile.safeParse(file).success)
    || new Set(files.map(file => file.sha256)).size !== files.length || new Set(files.map(file => file.id)).size !== files.length) {
    throw new Error("Välj högst fem olika JPG-, PNG- eller WebP-bilder på högst 10 MB vardera.");
  }
  const context = await getWorkOrderPhotoContext(workOrderId);
  if (!context?.ownOrder) throw new Error("Du kan lägga till bilder på dina accepterade och pågående arbetsorder, fram till förvaltningens godkännande.");
  const existing = await createAdminClient().from("Document").select("sha256,mimeType,sizeBytes").eq("organizationId", context.organizationId)
    .eq("workOrderId", workOrderId).eq("workOrderPhotoPhase", phase).is("archivedAt", null);
  if (existing.error) throw new Error("De sparade bilderna kunde inte kontrolleras.");
  const hashes = new Set((existing.data ?? []).map(row => row.sha256));
  const replay = (file: WorkOrderPhotoFile) => existing.data?.some(row =>
    row.sha256 === file.sha256 && row.mimeType === file.type && Number(row.sizeBytes) === file.size);
  if (!context.canUpload && !files.some(replay)) throw new Error("Du kan inte lägga till nya bilder efter godkännande.");
  if (context.canUpload && hashes.size + files.filter(file => !hashes.has(file.sha256)).length > WORK_ORDER_PHOTO_LIMIT) {
    throw new Error(`Det finns plats för ${Math.max(0, WORK_ORDER_PHOTO_LIMIT - hashes.size)} nya bilder av den här typen. Ändra urvalet och försök igen.`);
  }
  const staging = createAdminClient().storage.from(MAINTENANCE_STAGING_BUCKET);
  return Promise.all(files.map(async file => {
    const objectId = randomUUID();
    if (replay(file)) {
      const claim = signClaim({ ...context, ...file, phase, objectId, expiresAt: Date.now() + 2 * 3_600_000 });
      return { id: file.id, path: objectId, token: "", claim, replay: true };
    }
    if (!context.canUpload) return null;
    const { data, error } = await staging.createSignedUploadUrl(objectId, { upsert: false });
    if (error || !data) return null;
    const claim = signClaim({ ...context, ...file, phase, objectId, expiresAt: Date.now() + 2 * 3_600_000 });
    return { id: file.id, path: objectId, token: data.token, claim, replay: false };
  }));
}

export async function finalizeWorkOrderPhotos(workOrderId: string, tokens: string[]) {
  const context = await getWorkOrderPhotoContext(workOrderId);
  if (!context?.ownOrder) throw new Error("Arbetsordern tillhör inte ditt företag.");
  const admin = createAdminClient(), staging = admin.storage.from(MAINTENANCE_STAGING_BUCKET), destination = admin.storage.from(BUCKET);
  const savedIds: string[] = [], failedIds: string[] = [], seen = new Set<string>();
  let invalid = 0;
  for (const token of tokens) {
    const claim = readClaim(token, context);
    if (!claim || seen.has(claim.id)) { invalid += 1; continue; }
    seen.add(claim.id);
    try {
      const existing = await admin.from("Document").select("id,sha256,mimeType,sizeBytes").eq("organizationId", context.organizationId)
        .eq("workOrderId", workOrderId).eq("workOrderPhotoPhase", claim.phase).eq("sha256", claim.sha256).is("archivedAt", null).maybeSingle();
      if (existing.error) throw existing.error;
      if (!existing.data) {
        if (!context.canUpload) throw new Error("Arbetsordern kan inte längre ändras.");
        const staged = await staging.download(claim.objectId);
        if (staged.error || !staged.data || staged.data.size !== claim.size) throw new Error("Bilden kunde inte verifieras.");
        const bytes = Buffer.from(await staged.data.arrayBuffer());
        if (detectImageMimeType(bytes) !== claim.type || createHash("sha256").update(bytes).digest("hex") !== claim.sha256) throw new Error("Bilden har ändrats eller har fel filtyp.");
        if (!await validateListingImage(bytes)) throw new Error("Bilden kunde inte läsas. Välj en annan fil.");
        await reserveMaintenanceUpload(storageKey(claim));
        const uploaded = await destination.upload(storageKey(claim), bytes, { contentType: claim.type, upsert: false });
        if (uploaded.error) {
          const previous = await destination.download(storageKey(claim));
          if (previous.error || !previous.data || createHash("sha256").update(Buffer.from(await previous.data.arrayBuffer())).digest("hex") !== claim.sha256) throw uploaded.error;
        }
      }
      const committed = await admin.rpc("register_contractor_work_order_photo", {
        p_organization_id: context.organizationId, p_user_id: context.userId, p_work_order_id: workOrderId,
        p_document_id: claim.id, p_phase: claim.phase, p_file_name: claim.name,
        p_mime_type: claim.type, p_size_bytes: claim.size, p_sha256: claim.sha256,
      });
      if (committed.error || !committed.data) throw committed.error ?? new Error("Bilden kunde inte bekräftas.");
      savedIds.push(claim.id);
      await staging.remove([claim.objectId]).catch(() => undefined);
    } catch { failedIds.push(claim.id); }
  }
  return { savedIds, failedIds, invalid };
}

export async function workOrderPhotoFileUrl(workOrderId: string, documentId: string, preview: boolean) {
  const context = await getWorkOrderPhotoContext(workOrderId);
  if (!context || !workspaceRecordId(documentId)) return null;
  const admin = createAdminClient();
  const { data: document, error } = await admin.from("Document")
    .select("storageKey,storageBucket,mimeType,sha256,workOrderPhotoPhase")
    .eq("organizationId", context.organizationId).eq("workOrderId", workOrderId).eq("id", documentId).is("archivedAt", null).maybeSingle();
  if (error) throw new Error("Bilden kunde inte kontrolleras.");
  if (!document || document.storageBucket !== BUCKET || !["BEFORE", "AFTER"].includes(document.workOrderPhotoPhase)
    || !Object.hasOwn(WORK_ORDER_PHOTO_EXTENSIONS, document.mimeType) || !/^[a-f0-9]{64}$/.test(document.sha256)) return null;
  const expected = `${context.organizationId}/work-orders/${workOrderId}/${String(document.workOrderPhotoPhase).toLowerCase()}/${document.sha256}.${WORK_ORDER_PHOTO_EXTENSIONS[document.mimeType as WorkOrderPhotoFile["type"]]}`;
  if (document.storageKey !== expected) return null;
  const signed = await admin.storage.from(BUCKET).createSignedUrl(document.storageKey, 60, { download: !preview });
  if (signed.error || !signed.data) throw new Error("Bildfilen kunde inte hämtas.");
  return signed.data.signedUrl;
}
