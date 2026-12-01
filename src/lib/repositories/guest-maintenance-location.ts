import "server-only";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { readAllRelationRows, RELATION_PAGE_SIZE } from "@/lib/repositories/relation-pagination";

const PROPERTY_PAGE_SIZE = 20;
const allowedUnitTypes = ["APARTMENT", "STUDENT", "SHORT_TERM", "COMMERCIAL", "OFFICE", "RETAIL", "WAREHOUSE"];

async function guestLocationContext(requestId: string) {
  const user = await getCurrentUser();
  if (!user?.organizationId || !hasPermission(user.permissions, "maintenance", "update")) throw Error("Behörighet saknas.");
  const admin = createAdminClient();
  const organizationId = user.organizationId;
  const { data, error } = await admin.from("PublicIntake").select("brandId,commonArea")
    .eq("organizationId", organizationId).eq("kind", "maintenance").eq("maintenanceRequestId", requestId).maybeSingle();
  if (error || !data) throw Error("Gästärendet kunde inte läsas.");
  return { admin, organizationId, brandId: data.brandId, commonArea: data.commonArea };
}

function propertyQuery({ admin, organizationId, brandId }: Awaited<ReturnType<typeof guestLocationContext>>) {
  return admin.from("Property").select("id,name,address,city")
    .eq("organizationId", organizationId).eq("brandId", brandId).in("status", ["ACTIVE", "UNDER_RENOVATION"]);
}

const escapeLike = (value: string) => value.replace(/[\\%_]/g, "\\$&");

export async function searchGuestLocationProperties(requestId: string, address: string, city: string, page: number) {
  const context = await guestLocationContext(requestId);
  let query = propertyQuery(context);
  if (address) query = query.ilike("address", `%${escapeLike(address)}%`);
  if (city) query = query.ilike("city", `%${escapeLike(city)}%`);
  const offset = (page - 1) * PROPERTY_PAGE_SIZE;
  const { data, error } = await query.order("address").order("city").order("id").range(offset, offset + PROPERTY_PAGE_SIZE);
  if (error) throw Error("Fastigheterna kunde inte läsas.");
  const rows = data ?? [];
  return {
    properties: rows.slice(0, PROPERTY_PAGE_SIZE).map(p => ({ id: String(p.id), label: [p.name, p.address, p.city].filter(Boolean).join(" · ") })),
    page,
    hasNext: rows.length > PROPERTY_PAGE_SIZE,
  };
}

export async function listGuestLocationPropertyUnits(requestId: string, propertyId: string) {
  const context = await guestLocationContext(requestId);
  if (context.commonArea) return [];
  const { data, error } = await propertyQuery(context).eq("id", propertyId).maybeSingle();
  if (error || !data) throw Error("Fastigheten är inte tillgänglig för gästärendet.");
  const { admin, organizationId } = context;
  const result = await readAllRelationRows(after => {
    let query = admin.from("Unit").select("id,unitNumber,apartmentNumber,address,city")
      .eq("organizationId", organizationId).eq("propertyId", propertyId).neq("status", "ARCHIVED")
      .in("type", allowedUnitTypes).order("id").limit(RELATION_PAGE_SIZE);
    if (after) query = query.gt("id", after);
    return query;
  });
  if (result.error) throw Error("Objekten kunde inte läsas.");
  return (result.data ?? []).map(u => ({
    id: String(u.id), label: [u.address, u.city, u.apartmentNumber || u.unitNumber].filter(Boolean).join(" · "),
  })).sort((a, b) => a.label.localeCompare(b.label, "sv"));
}
