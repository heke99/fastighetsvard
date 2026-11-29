import { getCurrentUser } from "@/lib/auth";
import { createMyDocumentFileUrl } from "@/lib/repositories/portal-document-files";

const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
};

function unavailable(message: string, status: number) {
  return new Response(`<!doctype html><html lang="sv"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Dokumentet kan inte öppnas</title><body><main><h1>Dokumentet kan inte öppnas</h1><p>${message}</p><p><a href="/mina-sidor/dokument">Tillbaka till dina dokument</a></p><p><a href="/kontakt">Kontakta oss för hjälp eller en kopia</a></p></main></body></html>`, { status, headers: { ...headers, "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; base-uri 'none'; form-action 'none'", "X-Content-Type-Options": "nosniff" } });
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user?.personId) return unavailable("Logga in på Mina sidor igen och öppna dokumentet från listan.", 401);

  const { id } = await params;
  const download = new URL(request.url).searchParams.get("ladda-ner") === "1";
  try {
    const location = await createMyDocumentFileUrl(id, download);
    if (!location) return unavailable("Dokumentfilen hittades inte eller är inte längre tillgänglig för ditt konto.", 404);
    return new Response(null, { status: 303, headers: { ...headers, Location: location } });
  } catch { return unavailable("Ett tillfälligt problem hindrar hämtningen. Försök öppna dokumentet från listan igen.", 503); }
}
