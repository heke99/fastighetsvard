"use server";

import { revalidatePath } from "next/cache";
import type { AdminFormState } from "@/app/admin/actions";
import { requireOperationalPermission } from "@/lib/auth";
import { propertyScopeForPermission } from "@/lib/permissions";
import { listingTargetInScope } from "@/lib/repositories/operational-property";
import { updateUnitMediaCaption } from "@/lib/repositories/media-operations";
import { LISTING_MEDIA_CAPTION_MAX } from "@/lib/listing-upload";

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

    const caption = input.trim().replace(/\s+/g, " ");
    if (caption.length > LISTING_MEDIA_CAPTION_MAX) {
      return { status: "error", message: `Texten får innehålla högst ${LISTING_MEDIA_CAPTION_MAX} tecken.` };
    }

    const organizationId = user.organizationId!;
    const scope = propertyScopeForPermission(user, "listings", "update");
    if (!await listingTargetInScope(organizationId, scope, { mediaId }) ||
        !await updateUnitMediaCaption({ organizationId, mediaId, caption: caption || null })) {
      return { status: "error", message: "Mediefilen hittades inte." };
    }

    revalidatePath("/admin/annonser");
    return { status: "success", message: "Alternativtexten sparades." };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Alternativtexten kunde inte sparas." };
  }
}
