import { workOrderPhotoFileUrl } from "@/lib/repositories/work-order-photos";

export async function GET(request: Request, { params }: { params: Promise<{ id: string; photoId: string }> }) {
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };
  try {
    const { id, photoId } = await params;
    const url = await workOrderPhotoFileUrl(id, photoId, new URL(request.url).searchParams.get("visning") === "bild");
    if (!url) return new Response("Bilden hittades inte eller så saknas behörighet.", { status: 404, headers });
    return new Response(null, { status: 303, headers: { ...headers, Location: url } });
  } catch {
    return new Response("Bilden kunde inte hämtas. Försök igen.", { status: 503, headers });
  }
}
