import { ListingImageBusyError, publishedPhoto } from "@/lib/listing-image-variants";
import { getPublicProperty } from "@/lib/repositories/public-catalog";
import { LISTING_MEDIA_MIME_TYPES } from "@/lib/listing-upload";
import { PROPERTY_PHOTO_BUCKET, propertyPhotoId, propertyPhotoPath, propertyPhotoStorageKey, propertyPhotoToken } from "@/lib/property-photo";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const missing = () => new Response(null, { status: 404, headers });
const allowedTypes = new Set<string>(LISTING_MEDIA_MIME_TYPES);

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; token: string }> }) {
  const { id, token } = await params;
  if (!propertyPhotoId.test(id) || !propertyPhotoToken.test(token)) return missing();

  const visible = await getPublicProperty(id);
  if (visible?.photoUrl !== propertyPhotoPath(id, token)) {
    const user = await getCurrentUser();
    if (!user?.organizationId || !hasPermission(user.permissions, "properties", "read")) return missing();
    const { data, error } = await createAdminClient().from("Property").select("photoUrl")
      .eq("organizationId", user.organizationId).eq("id", id).maybeSingle();
    if (error || data?.photoUrl !== propertyPhotoPath(id, token)) return missing();
  }

  const { data, error: storageError } = await createAdminClient().storage
    .from(PROPERTY_PHOTO_BUCKET).download(propertyPhotoStorageKey(id, token));
  if (storageError || !data || !allowedTypes.has(data.type)) return missing();

  try {
    const bytes = await publishedPhoto(Buffer.from(await data.arrayBuffer()), data.type);
    return new Response(bytes, { headers: { ...headers, "Content-Type": data.type } });
  } catch (error) {
    if (error instanceof ListingImageBusyError) return new Response(null, { status: 503, headers: { ...headers, "Retry-After": "1" } });
    return missing();
  }
}
