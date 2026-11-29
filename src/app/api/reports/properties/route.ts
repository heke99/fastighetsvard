import { searchReportProperties } from "@/lib/repositories/report-workspace";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  const url = new URL(request.url), page = Number(url.searchParams.get("sida") ?? "1"), query = url.searchParams.get("q") ?? "";
  if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000 || query.length > 120) return Response.json({ error: "Sökningen är ogiltig." }, { status: 400, headers });
  try {
    const result = await searchReportProperties(query, page);
    if (!result) return Response.json({ error: "Behörighet saknas." }, { status: 403, headers });
    return Response.json(result, { headers });
  } catch { return Response.json({ error: "Fastigheterna kunde inte hämtas. Försök igen." }, { status: 503, headers }); }
}
