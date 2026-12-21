import { getCurrentUser } from "@/lib/auth";
import { getBranding } from "@/lib/branding";
import { propertyScopeForPermission } from "@/lib/permissions";
import { listingTargetInScope } from "@/lib/repositories/operational-property";
import { createAdminClient } from "@/lib/supabase/admin";
import { LISTING_IMAGE_WIDTHS } from "@/lib/listing-image";
import { ListingImageBusyError, listingImageVariant, publishedPhoto, readListingImageBytes } from "@/lib/listing-image-variants";

const responseHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/avif", "application/pdf"]);
const missing = () => new Response(null, { status: 404, headers: responseHeaders });

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (id.length > 128) return missing();
  const widthParam = new URL(request.url).searchParams.get("w");
  const width = widthParam === null ? null : Number(widthParam);
  if (width !== null && (!/^\d+$/.test(widthParam!) || !LISTING_IMAGE_WIDTHS.some(value => value === width))) {
    return new Response(null, { status: 400, headers: responseHeaders });
  }
  const admin = createAdminClient();
  const { data: media, error } = await admin.from("UnitMedia").select("unitId,storageKey").eq("id", id).maybeSingle();
  if (error || !media?.storageKey) return missing();

  const { data: visible } = await admin.from("published_listing_catalog").select("id")
    .eq("brandSlug", getBranding().brandSlug).eq("unitId", media.unitId).limit(1).maybeSingle();
  if (!visible) {
    const user = await getCurrentUser();
    const properties = user ? propertyScopeForPermission(user, "listings", "read") : [];
    if (!user?.organizationId || !await listingTargetInScope(user.organizationId, properties, { unitId: media.unitId })) {
      return missing();
    }
  }

  async function source() {
    const { data, error: storageError } = await admin.storage.from("listing-media").createSignedUrl(media!.storageKey!, 30);
    if (storageError || !data) throw new Error("Image unavailable");
    const response = await fetch(data.signedUrl, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000) });
    const type = response.headers.get("content-type")?.split(";")[0].trim();
    if (!response.ok || !response.body || !type || !allowedTypes.has(type)) throw new Error("Image unavailable");
    return { response, type };
  }
  try {
    if (width !== null) {
      const bytes = await listingImageVariant(media.storageKey, width, async () => {
        const { response, type } = await source();
        if (type === "application/pdf") { await response.body?.cancel(); throw new Error("PDF has no image variant"); }
        return readListingImageBytes(response);
      });
      return new Response(new Uint8Array(bytes), { headers: { ...responseHeaders, "Content-Type": "image/webp", "Content-Length": String(bytes.length) } });
    }
    const { response, type } = await source();
    const body = type === "application/pdf" ? response.body : await publishedPhoto(await readListingImageBytes(response), type);
    return new Response(body, {
      headers: {
        ...responseHeaders,
        "Content-Type": type,
        ...(type === "application/pdf" ? { "Content-Disposition": 'attachment; filename="planritning.pdf"' } : {}),
      },
    });
  } catch (error) {
    if (error instanceof ListingImageBusyError) return new Response(null, { status: 503, headers: { ...responseHeaders, "Retry-After": "1" } });
    return missing();
  }
}
