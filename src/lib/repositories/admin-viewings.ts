import "server-only";

import { requirePermission } from "@/lib/auth";
import { hasPermission, propertyScopeForPermission, propertyScopeIncludes } from "@/lib/permissions";
import { parsePageSize } from "@/lib/pagination";
import { createAdminClient } from "@/lib/supabase/admin";

export const VIEWING_KIND_LABELS: Record<string, string> = { INDIVIDUAL: "Individuell visning", GROUP: "Gruppvisning", DIGITAL: "Digital visning", SELF_SERVICE: "Självvisning" };
export const ATTENDEE_STATUS_LABELS: Record<string, string> = { INVITED: "Inbjuden", BOOKED: "Bokad", WAITLISTED: "Väntelista", CHECKED_IN: "Incheckad", ATTENDED: "Deltagit", NO_SHOW: "Utebliven", CANCELLED: "Avbokad" };

export type AdminViewing = {
  id: string; listingId: string; cancelledAt: string | null; scheduleVersion: number; kind: string; startsAt: string; endsAt: string; maxAttendees: number | null; location: string | null;
  listing: { id: string; title: string; unit: { id: string; propertyId: string; address: string; city: string; unitNumber: string } };
  bookedCount: number; canOpenListing: boolean; canManageListing: boolean;
};
type RawViewing = Omit<AdminViewing, "bookedCount" | "canOpenListing" | "canManageListing"> & { bookings: { count: number }[] };

export async function listAdminViewings(input: { page: number; pageSize: number; listingId?: string; viewingId?: string; period: "upcoming" | "past" | "all" }) {
  const user = await requirePermission("viewings", "read");
  if (!user.organizationId) throw new Error("Organisation saknas.");
  const admin = createAdminClient();
  const size = parsePageSize(input.pageSize);
  const page = Number.isSafeInteger(input.page) && input.page > 0 && input.page * size <= 2_147_483_647 ? input.page : 1;
  const now = new Date().toISOString();
  const select = "id,listingId,cancelledAt,scheduleVersion,kind,startsAt,endsAt,maxAttendees,location,listing:Listing!inner(id,title,unit:Unit!inner(id,propertyId,address,city,unitNumber)),bookings:ViewingAttendee(count)";
  const build = (head = false) => {
    let query = admin.from("Viewing").select(select, { count: "exact", head }).eq("organizationId", user.organizationId!)
      .eq("listing.organizationId", user.organizationId!).eq("listing.unit.organizationId", user.organizationId!)
      .in("bookings.status", ["BOOKED", "CHECKED_IN", "ATTENDED"]);
    if (input.listingId) query = query.eq("listingId", input.listingId);
    if (input.viewingId) query = query.eq("id", input.viewingId);
    else if (input.period === "upcoming") query = query.gte("endsAt", now).is("cancelledAt", null);
    else if (input.period === "past") query = query.lt("endsAt", now);
    return query;
  };
  const { data, error, count } = await build().order("startsAt", { ascending: input.period === "upcoming" }).order("id")
    .range(input.viewingId ? 0 : (page - 1) * size, input.viewingId ? 0 : page * size - 1);
  if (error && error.code !== "PGRST103") throw new Error("Visningarna kunde inte hämtas.");
  let total = count ?? 0;
  if (error?.code === "PGRST103") { const counted = await build(true); if (counted.error) throw new Error("Visningarna kunde inte räknas."); total = counted.count ?? 0; }
  const readScope = propertyScopeForPermission(user, "listings", "read");
  const updateScope = propertyScopeForPermission(user, "listings", "update");
  const items = ((data ?? []) as unknown as RawViewing[]).map(({ bookings, ...viewing }) => ({ ...viewing, bookedCount: bookings?.[0]?.count ?? 0, canOpenListing: propertyScopeIncludes(readScope, viewing.listing.unit.propertyId), canManageListing: propertyScopeIncludes(updateScope, viewing.listing.unit.propertyId) }));
  return { items, total };
}

export async function listAdminViewingAttendees(viewing: AdminViewing, input: { page: number; pageSize: number; status?: string }) {
  const user = await requirePermission("viewings", "read");
  if (!user.organizationId) throw new Error("Organisation saknas.");
  const admin = createAdminClient();
  // A scoped parent is checked again here; the caller cannot nominate arbitrary attendee IDs.
  const parent = await admin.from("Viewing").select("id,listingId").eq("organizationId", user.organizationId).eq("id", viewing.id).maybeSingle();
  if (parent.error || !parent.data || parent.data.listingId !== viewing.listingId) throw new Error("Visningen hittades inte.");
  const size = parsePageSize(input.pageSize);
  const page = Number.isSafeInteger(input.page) && input.page > 0 && input.page * size <= 2_147_483_647 ? input.page : 1;
  const build = (head = false) => {
    let query = admin.from("ViewingAttendee").select("id,personId,applicationId,status,createdAt", { count: "exact", head }).eq("viewingId", viewing.id);
    if (input.status && Object.hasOwn(ATTENDEE_STATUS_LABELS, input.status)) query = query.eq("status", input.status);
    return query;
  };
  const { data, error, count } = await build().order("createdAt").order("id").range((page - 1) * size, page * size - 1);
  if (error && error.code !== "PGRST103") throw new Error("Deltagarna kunde inte hämtas.");
  let total = count ?? 0;
  if (error?.code === "PGRST103") { const counted = await build(true); if (counted.error) throw new Error("Deltagarna kunde inte räknas."); total = counted.count ?? 0; }
  const rows = data ?? [];
  const canReadPersons = hasPermission(user.permissions, "persons", "read");
  const canReadApplications = propertyScopeIncludes(propertyScopeForPermission(user, "applications", "read"), viewing.listing.unit.propertyId);
  const personIds = [...new Set(rows.map(row => row.personId))];
  const applicationIds = [...new Set(rows.flatMap(row => row.applicationId ? [row.applicationId] : []))];
  const [people, applications] = await Promise.all([
    personIds.length && canReadPersons ? admin.from("Person").select("id,firstName,lastName,email,phone,protectedIdentity").eq("organizationId", user.organizationId).in("id", personIds) : Promise.resolve({ data: [], error: null }),
    applicationIds.length && canReadApplications ? admin.from("Application").select("id").eq("organizationId", user.organizationId).eq("listingId", viewing.listingId).in("id", applicationIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (people.error || applications.error) throw new Error("Deltagarnas behöriga uppgifter kunde inte hämtas.");
  const persons = new Map((people.data ?? []).map(person => [person.id, person] as const));
  const allowedApplications = new Set((applications.data ?? []).map(application => application.id));
  return { total, items: rows.map(row => {
    const person = persons.get(row.personId);
    const visible = person && !person.protectedIdentity;
    return { id: row.id, status: row.status, createdAt: row.createdAt, name: person?.protectedIdentity ? "Skyddad person" : visible ? `${person.firstName} ${person.lastName}` : "Deltagare", personId: visible ? person.id : null, email: visible ? person.email : null, phone: visible ? person.phone : null, applicationId: row.applicationId && allowedApplications.has(row.applicationId) ? row.applicationId : null };
  }) };
}
