import "server-only";
import { parsePageSize } from "@/lib/pagination";
import { getCurrentUser } from "@/lib/auth";
import { propertyScopeForPermission } from "@/lib/permissions";
import { adminSearchKinds, adminSearchPattern, type AdminSearchKind } from "@/lib/admin-search";
import { createAdminClient } from "@/lib/supabase/admin";

type SearchRow = Record<string, unknown>;
export interface AdminSearchSection {
  kind: AdminSearchKind;
  label: string;
  total: number;
  unavailable: boolean;
  items: { id: string; title: string; description: string; href: string }[];
}

/** All search permissions are re-evaluated on the server, including property assignments. */
export async function searchAdminRecords(input: string, kind?: AdminSearchKind, page = 1, requestedPageSize = 50): Promise<AdminSearchSection[]> {
  const user = await getCurrentUser();
  const term = input.trim().slice(0, 120);
  if (!user?.organizationId || term.length < 2) return [];
  const admin = createAdminClient();
  const pattern = adminSearchPattern(term);
  const definitions = [
    { kind: "properties", table: "Property", select: "id,name,address,city", fields: ["name", "address", "city", "designation"], title: (r: SearchRow) => r.name, description: (r: SearchRow) => `${r.address ?? ""}, ${r.city ?? ""}`, href: (id: string) => `/admin/fastigheter?fastighet=${id}` },
    { kind: "units", table: "Unit", select: "id,unitNumber,address,city", fields: ["unitNumber", "address", "city"], title: (r: SearchRow) => r.unitNumber, description: (r: SearchRow) => `${r.address ?? ""}, ${r.city ?? ""}`, href: (id: string) => `/admin/objekt?objekt=${id}` },
    { kind: "listings", table: "Listing", select: "id,title,status,scopeUnit:Unit!Listing_unitId_fkey!inner(propertyId)", fields: ["title"], title: (r: SearchRow) => r.title, description: () => "Annons", href: (id: string) => `/admin/annonser?hantera=${id}` },
    { kind: "persons", table: "Person", select: "id,firstName,lastName,email", fields: ["firstName", "lastName", "email"], title: (r: SearchRow) => `${r.firstName ?? ""} ${r.lastName ?? ""}`, description: (r: SearchRow) => r.email, href: (id: string) => `/admin/hyresgaster/${id}` },
    { kind: "contracts", table: "Contract", select: "id,contractNumber", fields: ["contractNumber"], title: (r: SearchRow) => r.contractNumber, description: () => "Avtal", href: (id: string) => `/admin/avtal?avtal=${id}` },
    { kind: "invoices", table: "Invoice", select: "id,invoiceNumber", fields: ["invoiceNumber"], title: (r: SearchRow) => r.invoiceNumber, description: () => "Faktura", href: (id: string) => `/admin/fakturor?faktura=${id}` },
    { kind: "maintenance", table: "MaintenanceRequest", select: "id,requestNumber,title", fields: ["title"], title: (r: SearchRow) => r.title, description: (r: SearchRow) => r.requestNumber, href: (id: string) => `/admin/felanmalan?arende=${id}` },
    { kind: "workorders", table: "WorkOrder", select: "id,orderNumber,title", fields: ["title"], title: (r: SearchRow) => r.title, description: (r: SearchRow) => r.orderNumber, href: (id: string) => `/admin/arbetsorder?order=${id}` },
  ] as const;
  const allowed = definitions.filter(definition => {
    if (kind && definition.kind !== kind) return false;
    const scope = propertyScopeForPermission(user, definition.kind, "read");
    return scope === null || (definition.kind === "listings" && scope.length > 0);
  });
  return Promise.all(allowed.map(async definition => {
    const limit = kind ? parsePageSize(requestedPageSize) : 5;
    const offset = kind ? (page - 1) * limit : 0;
    let query = admin.from(definition.table).select(definition.select, { count: "exact" })
      .eq("organizationId", user.organizationId!);
    if ((definition.kind === "maintenance" || definition.kind === "workorders") && /^#?\d{1,9}$/.test(term)) {
      query = query.eq(definition.kind === "maintenance" ? "requestNumber" : "orderNumber", Number(term.replace(/^#/, "")));
    } else query = query.or(definition.fields.map(field => `${field}.ilike.${pattern}`).join(","));
    if (definition.kind === "persons") query = query.eq("protectedIdentity", false);
    if (definition.kind === "listings") {
      const scope = propertyScopeForPermission(user, "listings", "read");
      if (scope !== null) query = query.in("scopeUnit.propertyId", scope);
    }
    const { data, error, count } = await query.order("id").range(offset, offset + limit - 1);
    const unavailable = Boolean(error && error.code !== "PGRST103");
    if (unavailable) console.error("admin_search_failed", { resource: definition.kind, code: error?.code });
    return {
      kind: definition.kind, label: adminSearchKinds[definition.kind], total: count ?? 0, unavailable,
      items: unavailable ? [] : ((data ?? []) as unknown as SearchRow[]).map(row => ({
        id: String(row.id), title: String(definition.title(row) || "Utan namn"),
        description: String(definition.description(row) || ""), href: definition.href(encodeURIComponent(String(row.id))),
      })),
    };
  }));
}
