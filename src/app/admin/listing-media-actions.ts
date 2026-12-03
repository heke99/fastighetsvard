"use server";

import { revalidatePath } from "next/cache";
import type { AdminFormState } from "@/app/admin/actions";
import { AuthError, requireOperationalPermission } from "@/lib/auth";
import { propertyScopeForPermission } from "@/lib/permissions";
import { listingTargetInScope } from "@/lib/repositories/operational-property";
import { updateUnitMediaCaption } from "@/lib/repositories/media-operations";
import { LISTING_MEDIA_CAPTION_MAX } from "@/lib/listing-upload";
import { createAdminClient } from "@/lib/supabase/admin";

export async function reorderListingMediaAction(_previous: AdminFormState, formData: FormData): Promise<AdminFormState> {
  try {
    const user = await requireOperationalPermission("listings", "update");
    const unitId = String(formData.get("unitId") ?? "");
    const expectedIds: unknown = JSON.parse(String(formData.get("expectedIds") ?? "null"));
    const mediaIds: unknown = JSON.parse(String(formData.get("mediaIds") ?? "null"));
    const validIds = (ids: unknown): ids is string[] => Array.isArray(ids) && ids.length <= 1000 && ids.every(id => typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id));
    if (!validIds(expectedIds) || !validIds(mediaIds) || !unitId) return { status: "error", message: "Bildordningen är ogiltig." };
    const organizationId = user.organizationId!;
    const scope = propertyScopeForPermission(user, "listings", "update");
    if (!await listingTargetInScope(organizationId, scope, { unitId })) return { status: "error", message: "Objektet hittades inte." };
    const { data, error } = await createAdminClient().rpc("reorder_listing_media", {
      p_organization_id: organizationId, p_user_id: user.id, p_unit_id: unitId,
      p_expected_ids: expectedIds, p_media_ids: mediaIds,
    });
    if (error || data !== true) return { status: "error", message: error?.code === "PT409" || error?.code === "40001" ? "Bilderna har ändrats. Ladda om sidan innan du ordnar dem igen." : "Bildordningen kunde inte sparas. Försök igen." };
    revalidatePath("/admin/annonser");
    return { status: "success", message: "Bildordningen sparades." };
  } catch (error) {
    if (error instanceof AuthError) return { status: "error", message: error.message };
    return { status: "error", message: "Bildordningen kunde inte sparas. Försök igen." };
  }
}

export async function updateListingMediaCaptionAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  try {
    const user = await requireOperationalPermission("listings", "update");
    const mediaId = formData.get("mediaId");
    const input = formData.get("caption");
    if (typeof mediaId !== "string" || !mediaId || typeof input !== "string") {
      return { status: "error", message: "Mediefilen eller bildtextfältet saknas." };
    }
    const rawVersion = formData.get("expectedCaptionVersion");
    if (typeof rawVersion !== "string" || !/^\d{1,10}$/.test(rawVersion) || Number(rawVersion) > 2_147_483_647) {
      return { status: "error", message: "Ladda om sidan innan du sparar alternativtexten." };
    }

    const caption = input.trim().replace(/\s+/g, " ");
    if (caption.length > LISTING_MEDIA_CAPTION_MAX) {
      return { status: "error", message: `Texten får innehålla högst ${LISTING_MEDIA_CAPTION_MAX} tecken.` };
    }

    const organizationId = user.organizationId!;
    const scope = propertyScopeForPermission(user, "listings", "update");
    if (!await listingTargetInScope(organizationId, scope, { mediaId })) {
      return { status: "error", message: "Mediefilen hittades inte." };
    }
    const result = await updateUnitMediaCaption({ mediaId, expectedVersion: Number(rawVersion), caption: caption || null });
    if (!result) return { status: "error", message: "Mediefilen hittades inte." };
    const data = { caption: result.caption, captionVersion: result.captionVersion };
    if (result.status === "conflict") {
      return { status: "error", message: "Alternativtexten har ändrats av någon annan. Din text finns kvar.", data: { ...data, captionConflict: true } };
    }

    revalidatePath("/admin/annonser");
    return { status: "success", message: "Alternativtexten sparades.", data };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Alternativtexten kunde inte sparas." };
  }
}
