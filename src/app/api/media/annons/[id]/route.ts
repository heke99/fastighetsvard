import { getCurrentUser } from "@/lib/auth";
import { getBranding } from "@/lib/branding";
import { propertyScopeForPermission } from "@/lib/permissions";
import { listingTargetInScope } from "@/lib/repositories/operational-property";
import { createAdminClient } from "@/lib/supabase/admin";

const responseHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/avif", "application/pdf"]);
const missing = () => new Response(null, { status: 404, headers: responseHeaders });

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (id.length > 128) return missing();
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

  const { data, error: storageError } = await admin.storage.from("listing-media").createSignedUrl(media.storageKey, 30);
  if (storageError || !data) return missing();
  let response: Response;
  try {
    response = await fetch(data.signedUrl, { cache: "no-store", redirect: "error" });
  } catch {
    return missing();
  }
  const type = response.headers.get("content-type")?.split(";")[0].trim();
  if (!response.ok || !response.body || !type || !allowedTypes.has(type)) return missing();

  return new Response(response.body, {
    headers: {
      ...responseHeaders,
      "Content-Type": type,
      ...(type === "application/pdf" ? { "Content-Disposition": 'attachment; filename="planritning.pdf"' } : {}),
    },
  });
}
