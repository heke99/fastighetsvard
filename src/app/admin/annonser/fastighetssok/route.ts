import { NextRequest, NextResponse } from "next/server";
import { listingPropertyChoices } from "@/lib/repositories/listing-property-choices";
import { parsePage } from "@/lib/pagination";

export async function GET(request: NextRequest) {
  try {
    const result = await listingPropertyChoices((request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 120), parsePage(request.nextUrl.searchParams.get("sida") ?? undefined));
    return NextResponse.json(result ?? { error: "Du saknar behörighet att läsa annonser." }, { status: result ? 200 : 403, headers: { "Cache-Control": "private, no-store" } });
  } catch { return NextResponse.json({ error: "Fastigheterna kunde inte hämtas. Försök igen." }, { status: 503, headers: { "Cache-Control": "private, no-store" } }); }
}
