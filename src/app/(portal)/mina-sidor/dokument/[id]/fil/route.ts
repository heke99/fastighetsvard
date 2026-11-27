import { getCurrentUser } from "@/lib/auth";
import { createMyDocumentFileUrl } from "@/lib/repositories/portal-document-files";

const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
};

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user?.personId) return new Response("Logga in för att öppna dokument.", { status: 401, headers });

  const { id } = await params;
  const download = new URL(request.url).searchParams.get("ladda-ner") === "1";
  const location = await createMyDocumentFileUrl(id, download);
  if (!location) return new Response("Dokumentfilen hittades inte.", { status: 404, headers });

  return new Response(null, { status: 303, headers: { ...headers, Location: location } });
}
