import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { propertyScopeForPermission } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminSearchPattern } from "@/lib/admin-search";
import { parseAdminPage } from "@/components/admin/AdminPagination";

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user?.organizationId) return NextResponse.json({ error: "Logga in igen för att söka objekt." }, { status: 401 });
  const scope = propertyScopeForPermission(user, "listings", "create");
  if (scope?.length === 0) return NextResponse.json({ error: "Du saknar behörighet att skapa annonser." }, { status: 403 });
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 120);
  const page = parseAdminPage(request.nextUrl.searchParams.get("sida") ?? undefined);
  let query = createAdminClient().from("Unit").select("id,propertyId,unitNumber,address,city,rent,price,description,type", { count: "exact" })
    .eq("organizationId", user.organizationId).in("type", ["APARTMENT","STUDENT","SHORT_TERM","COMMERCIAL","OFFICE","RETAIL","WAREHOUSE"]).in("status", ["NOT_PUBLISHED", "UPCOMING", "DRAFT", "PUBLISHED"]);
  if (scope !== null) query = query.in("propertyId", scope);
  if (q) { const pattern = adminSearchPattern(q); query = query.or(`unitNumber.ilike.${pattern},address.ilike.${pattern}`); }
  const { data, error, count } = await query.order("unitNumber").order("id").range((page - 1) * 50, page * 50 - 1);
  if (error && error.code !== "PGRST103") return NextResponse.json({ error: "Objekten kunde inte hämtas. Försök igen." }, { status: 503 });
  return NextResponse.json({ items: (data ?? []).map(row => ({
    id: row.id, label: `${row.unitNumber} · ${row.address}, ${row.city} · Fastighets-ID ${row.propertyId}`, rent: row.rent == null ? "" : String(row.rent), price: row.price == null ? "" : String(row.price),
    title: `${row.address}, ${row.city}`.slice(0, 300), description: row.description ?? "", type: row.type,
  })), total: count ?? 0, page }, { headers: { "Cache-Control": "private, no-store" } });
}
