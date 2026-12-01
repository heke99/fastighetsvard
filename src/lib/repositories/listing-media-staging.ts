import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { hmacSha256, safeEqual } from "@/lib/crypto";
import {
  LISTING_MEDIA_MAX_BYTES,
  LISTING_MEDIA_MAX_FILES,
  LISTING_MEDIA_MIME_TYPES,
  LISTING_STAGE_BUCKET,
} from "@/lib/listing-upload";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSupabaseSecretKey } from "@/lib/supabase/env";

const fileSchema = z.object({
  name: z.string().min(1).max(255),
  type: z.enum(LISTING_MEDIA_MIME_TYPES),
  size: z.number().int().positive().max(LISTING_MEDIA_MAX_BYTES),
  kind: z.enum(["IMAGE", "FLOORPLAN"]),
});

export const listingUploadRequest = z.object({
  unitId: z.string().min(1).max(128),
  listingId: z.string().min(1).max(128).optional(),
  files: z.array(fileSchema.extend({ resumeTicket: z.string().max(3072).optional() })).min(1).max(LISTING_MEDIA_MAX_FILES),
});

interface UploadScope {
  organizationId: string;
  userId: string;
  unitId: string;
  listingId?: string;
}

const TICKET_SCOPE = "listing-media-stage:";
const MAX_TICKET_LENGTH = 3072;
const TICKET_TTL_MS = 60 * 60 * 1000;
const signingKey = () => getSupabaseSecretKey();

export async function protectListingStage(admin: ReturnType<typeof createAdminClient>, id: string) {
  const { data, error } = await admin.rpc("protect_listing_stage", { p_id: id });
  if (error) throw new Error("Bilduppladdningen kunde inte förberedas. Försök igen.");
  if (!data) throw new Error("Den tillfälliga filen har börjat städas bort. Välj filen igen.");
}

export async function cleanupListingMediaStaging() {
  const admin = createAdminClient();
  const staging = admin.storage.from(LISTING_STAGE_BUCKET);
  const claims = await admin.rpc("claim_listing_stage_cleanup", { p_limit: 25 });
  if (claims.error) throw new Error("Annonsstädningen kunde inte hämta tillfälliga filer.");
  const pending = claims.data as { id: string; claimToken: string }[];
  if (pending.length === 0) return { checked: 0, removed: 0 };
  const { error } = await staging.remove(pending.map(claim => claim.id));
  if (error) throw new Error("Annonsstädningen kunde inte ta bort tillfälliga filer.");

  const results = await Promise.all(pending.map(claim =>
    admin.rpc("finish_listing_stage_cleanup", { p_id: claim.id, p_token: claim.claimToken })
  ));
  return { checked: pending.length, removed: results.filter(result => !result.error && result.data === true).length };
}

export async function prepareListingMediaUploads(scope: UploadScope, files: (z.infer<typeof fileSchema> & { resumeTicket?: string })[]) {
  const admin = createAdminClient();
  const staging = admin.storage.from(LISTING_STAGE_BUCKET);
  return Promise.all(files.map(async ({ resumeTicket, ...file }) => {
    // Renewal is authorized again by the preparation action. Keep the original
    // media identity even when an upload response or finalization was lost.
    const previous = resumeTicket ? readTicket(resumeTicket, scope, true) : null;
    if (previous && (previous.name !== file.name || previous.type !== file.type || previous.size !== file.size || previous.kind !== file.kind)) {
      throw new Error("Filurvalet har ändrats. Ta bort filen och välj den igen.");
    }
    const id = previous?.id ?? randomUUID();
    const path = id;
    await protectListingStage(admin, id);
    const { data, error } = await staging.createSignedUploadUrl(path, { upsert: Boolean(previous) });
    if (error) throw new Error("Uppladdningen kunde inte förberedas.");
    const expiresAt = Date.now() + TICKET_TTL_MS;
    const payload = Buffer.from(JSON.stringify({ ...scope, id, expiresAt, ...file })).toString("base64url");
    return { path, token: data.token, ticket: `${payload}.${hmacSha256(signingKey(), TICKET_SCOPE + payload)}`, expiresAt, upsert: Boolean(previous) };
  }));
}

const ticketSchema = fileSchema.extend({
  organizationId: z.string(),
  userId: z.string(),
  unitId: z.string(),
  listingId: z.string().optional(),
  id: z.string().uuid(),
  expiresAt: z.number(),
});

function readTicket(value: string, scope: UploadScope, renewal = false) {
  if (value.length > MAX_TICKET_LENGTH) throw new Error("Ogiltig bilduppladdning.");
  const [payload, signature, extra] = value.split(".");
  if (!payload || !signature || extra !== undefined || !safeEqual(signature, hmacSha256(signingKey(), TICKET_SCOPE + payload))) {
    throw new Error("Ogiltig bilduppladdning.");
  }
  const file = ticketSchema.parse(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
  if ((!renewal && file.expiresAt <= Date.now()) || file.organizationId !== scope.organizationId
    || file.userId !== scope.userId || file.unitId !== scope.unitId || file.listingId !== scope.listingId) {
    throw new Error("Bilduppladdningen har gått ut eller tillhör ett annat objekt.");
  }
  return file;
}

export function readStagedListingMedia(formData: FormData, scope: UploadScope) {
  const values = formData.getAll("listingMediaTicket");
  if (values.length > LISTING_MEDIA_MAX_FILES) throw new Error("Du kan ladda upp högst 12 filer per gång.");
  const seen = new Set<string>();

  return values.map((value) => {
    if (typeof value !== "string" || value.length > MAX_TICKET_LENGTH) throw new Error("Ogiltig bilduppladdning.");
    const file = readTicket(value, scope);
    if (seen.has(file.id)) {
      throw new Error("Bilduppladdningen har gått ut, har redan angetts eller tillhör ett annat objekt.");
    }
    seen.add(file.id);
    return file;
  });
}
