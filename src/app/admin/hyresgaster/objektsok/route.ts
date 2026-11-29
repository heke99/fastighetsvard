import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { parsePage } from "@/lib/pagination";
import { contractUnitChoices } from "@/lib/repositories/contract-unit-choices";
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user?.organizationId) return NextResponse.json({ error: "Logga in igen för att söka objekt." }, { status: 401 });
  if (!hasPermission(user.permissions,"contracts","create")) return NextResponse.json({ error: "Behörighet saknas." }, { status: 403 });
  const params = new URL(request.url).searchParams;
  try { return NextResponse.json(await contractUnitChoices(params.get("q") ?? "", parsePage(params.get("sida") ?? undefined)), { headers: { "Cache-Control": "private, no-store" } }); }
  catch { return NextResponse.json({ error: "Objekten kunde inte hämtas. Försök igen." }, { status: 503 }); }
}
