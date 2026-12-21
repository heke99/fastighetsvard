import "server-only";
import { parsePageSize } from "@/lib/pagination";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { isContractorAccount } from "@/lib/role-routing";
import { createAdminClient } from "@/lib/supabase/admin";
import { readAllRelationRows, RELATION_PAGE_SIZE } from "@/lib/repositories/relation-pagination";
import { readWorkspaceUserLabels } from "@/lib/repositories/workspace-user-labels";
import { ACTIVE_WORK_ORDER_STATUSES, SCHEDULED_WORK_ORDER_STATUSES, NEW_WORK_ORDER_STATUSES, COMPLETED_WORK_ORDER_STATUSES, workspaceRecordId, type WorkOrderFilters } from "@/lib/work-order-workspace";

type Row = Record<string, any>;
const COLUMNS = "id,organizationId,requestId,supplierId,assigneeUserId,orderNumber,status,reviewVersion,priority,title,description,accessInfo,scheduledAt,completedAt,timeReported,materialsUsed,cost,notes,invoiceReference,invoiceReferenceMissing,approvedAt,createdAt,updatedAt";
const escapeSearch = (value: string) => value.replace(/[\\%_]/g, "\\$&");

async function context(contractor: boolean) {
  const user = await getCurrentUser();
  if (!user?.organizationId || (contractor
    ? !user.supplierId || !isContractorAccount(user.roleSlugs)
    : !hasPermission(user.permissions, "workorders", "read"))) throw new Error("Behörighet saknas.");
  return user as typeof user & { organizationId: string };
}

async function hydrate(rows: Row[], organizationId: string, contractor: boolean): Promise<Row[]> {
  if (!rows.length) return [];
  const admin = createAdminClient();
  const requestIds = [...new Set(rows.map(row => row.requestId).filter(Boolean))];
  const supplierIds = [...new Set(rows.map(row => row.supplierId).filter(Boolean))];
  const assigneeIds = [...new Set(rows.map(row => row.assigneeUserId).filter(Boolean))];
  const [requests, suppliers, assignees] = await Promise.all([
    requestIds.length ? admin.from("MaintenanceRequest").select("id,personId,unitId,propertyId,requestNumber,contactPhone,preferredTime,masterKeyAllowed,petsInHome,room")
      .eq("organizationId", organizationId).in("id", requestIds) : { data: [], error: null },
    supplierIds.length ? admin.from("Supplier").select("id,name").eq("organizationId", organizationId).in("id", supplierIds) : { data: [], error: null },
    !contractor ? readWorkspaceUserLabels(organizationId, assigneeIds) : new Map<string, { id: string; name: string }>(),
  ]);
  if (requests.error || suppliers.error) throw new Error("Arbetsorderns uppgifter kunde inte läsas.");
  const requestRows = (requests.data ?? []) as Row[];
  const unitIds = [...new Set(requestRows.map(row => row.unitId).filter(Boolean))];
  const propertyIds = [...new Set(requestRows.map(row => row.propertyId).filter(Boolean))];
  const personIds = [...new Set(requestRows.map(row => row.personId).filter(Boolean))];
  const [units, properties, persons] = await Promise.all([
    unitIds.length ? admin.from("Unit").select("id,address,city,unitNumber").eq("organizationId", organizationId).in("id", unitIds) : { data: [], error: null },
    propertyIds.length ? admin.from("Property").select("id,address,city,name").eq("organizationId", organizationId).in("id", propertyIds) : { data: [], error: null },
    personIds.length ? admin.from("Person").select("id,protectedIdentity").eq("organizationId", organizationId).in("id", personIds) : { data: [], error: null },
  ]);
  if (units.error || properties.error || persons.error) throw new Error("Arbetsorderns plats och kontakt kunde inte läsas.");
  const byId = (items: Row[]) => new Map(items.map(row => [row.id, row]));
  const unitMap = byId(units.data ?? []), propertyMap = byId(properties.data ?? []), personMap = byId(persons.data ?? []);
  const requestMap = byId(requestRows.map(row => ({
    ...row,
    contactPhone: row.personId && (personMap.get(row.personId)?.protectedIdentity !== false) ? null : row.contactPhone,
    unit: unitMap.get(row.unitId) ?? null,
    property: propertyMap.get(row.propertyId) ?? null,
  })));
  const supplierMap = byId(suppliers.data ?? []);
  return rows.map(row => ({ ...row, request: requestMap.get(row.requestId) ?? null, supplier: supplierMap.get(row.supplierId) ?? null, assignee: assignees.get(row.assigneeUserId) ?? null }));
}

export async function listWorkOrderWorkspace(filters: WorkOrderFilters, page: number, contractor = false, requestedPageSize = 50) {
  const pageSize = parsePageSize(requestedPageSize);
  const user = await context(contractor);
  const safePage = Number.isSafeInteger(page) && page > 0 && page * pageSize <= 2_147_483_647 ? page : 1;
  let query = createAdminClient().from("WorkOrder").select(COLUMNS, { count: "exact" }).eq("organizationId", user.organizationId);
  // The supplier restriction comes exclusively from the authenticated account.
  if (contractor) query = query.eq("supplierId", user.supplierId!);
  else if (filters.supplierId === "internal") query = query.is("supplierId", null);
  else if (filters.supplierId) query = query.eq("supplierId", filters.supplierId);
  if (filters.status === "active") query = query.in("status", ACTIVE_WORK_ORDER_STATUSES);
  else if (filters.status === "new") query = query.in("status", NEW_WORK_ORDER_STATUSES);
  else if (filters.status === "completed") query = query.in("status", COMPLETED_WORK_ORDER_STATUSES);
  else if (filters.status === "invoiced_missing_reference") query = query.eq("invoiceReferenceMissing", true);
  else if (filters.status !== "all") query = query.eq("status", filters.status);
  if (filters.query) {
    const number = Number(filters.query.replace(/^#/, ""));
    query = /^#?\d+$/.test(filters.query)
      ? query.eq("orderNumber", Number.isSafeInteger(number) && number <= 2_147_483_647 ? number : -1)
      : query.ilike("title", `%${escapeSearch(filters.query)}%`);
  }
  if (filters.priority) query = query.eq("priority", filters.priority);
  const now = new Date().toISOString();
  if (filters.schedule === "unscheduled") query = query.is("scheduledAt", null);
  if (filters.schedule === "overdue") query = query.in("status", SCHEDULED_WORK_ORDER_STATUSES).lt("scheduledAt", now);
  if (filters.schedule === "upcoming") query = query.in("status", SCHEDULED_WORK_ORDER_STATUSES).gte("scheduledAt", now);
  if (filters.sort === "priority") query = query.order("priority", { ascending: false });
  if (filters.sort === "scheduled") query = query.order("scheduledAt", { ascending: true, nullsFirst: false });
  const ordered = query.order("createdAt", { ascending: filters.sort === "oldest" }).order("id");
  const { data, error, count } = await ordered.range((safePage - 1) * pageSize, safePage * pageSize - 1);
  if (error && error.code !== "PGRST103") throw new Error("Arbetsorder kunde inte läsas.");
  let total = count ?? 0;
  if (error?.code === "PGRST103") {
    const recount = await ordered.range(0, 0);
    if (recount.error && recount.error.code !== "PGRST103") throw new Error("Arbetsorder kunde inte räknas.");
    total = recount.count ?? 0;
  }
  return { items: await hydrate((data ?? []) as Row[], user.organizationId, contractor), total };
}

export async function getWorkOrderWorkspaceDetail(id: string, contractor = false) {
  const user = await context(contractor);
  if (!workspaceRecordId(id)) return null;
  let query = createAdminClient().from("WorkOrder").select(COLUMNS).eq("organizationId", user.organizationId).eq("id", id);
  if (contractor) query = query.eq("supplierId", user.supplierId!);
  const { data, error } = await query.maybeSingle();
  if (error) throw new Error("Arbetsordern kunde inte läsas.");
  if (!data) return null;
  return (await hydrate([data as Row], user.organizationId, contractor))[0];
}

export async function listWorkOrderSupplierChoices() {
  const user = await getCurrentUser();
  if (!user?.organizationId || !hasPermission(user.permissions, "workorders", "read")) return [];
  const { data, error } = await readAllRelationRows(afterId => {
    let query = createAdminClient().from("Supplier").select("id,name,specialty,isActive").eq("organizationId", user.organizationId!)
      .order("id").limit(RELATION_PAGE_SIZE);
    if (afterId) query = query.gt("id", afterId);
    return query;
  });
  if (error) throw new Error("Entreprenörerna kunde inte läsas.");
  return (data ?? []).sort((a, b) => String(a.name).localeCompare(String(b.name), "sv"));
}

export async function listSupplierWorkspace(search: string, active: string, page: number, id?: string, requestedPageSize = 50): Promise<{ items: Row[]; total: number }> {
  const pageSize = parsePageSize(requestedPageSize);
  const user = await getCurrentUser();
  if (!user?.organizationId || !hasPermission(user.permissions, "suppliers", "read")) throw new Error("Behörighet saknas.");
  const admin = createAdminClient();
  let query = admin.from("Supplier").select("id,name,orgNumber,email,phone,specialty,isActive,createdAt,orders:WorkOrder(count)", { count: "exact" })
    .eq("organizationId", user.organizationId).eq("orders.organizationId", user.organizationId);
  if (id) query = query.eq("id", id);
  if (search) query = query.ilike("name", `%${escapeSearch(search)}%`);
  if (active === "active" || active === "inactive") query = query.eq("isActive", active === "active");
  const ordered = query.order("name").order("id");
  const { data, count, error } = await ordered.range((page - 1) * pageSize, page * pageSize - 1);
  if (error && error.code !== "PGRST103") throw new Error("Entreprenörerna kunde inte läsas.");
  let total = count ?? 0;
  if (error?.code === "PGRST103") {
    const recount = await ordered.range(0, 0);
    if (recount.error && recount.error.code !== "PGRST103") throw new Error("Entreprenörerna kunde inte räknas.");
    total = recount.count ?? 0;
  }
  const rows = (data ?? []) as Row[];
  const ids = rows.map(row => row.id);
  const accounts = ids.length ? await readAllRelationRows(afterId => {
    let accountQuery = admin.from("User").select("id,supplierId,email,isActive").eq("organizationId", user.organizationId!)
      .in("supplierId", ids).order("id").limit(RELATION_PAGE_SIZE);
    if (afterId) accountQuery = accountQuery.gt("id", afterId);
    return accountQuery;
  }) : { data: [], error: null };
  if (accounts.error) throw new Error("Portalkontona kunde inte läsas.");
  return { items: rows.map(row => ({ ...row, users: (accounts.data ?? []).filter(account => account.supplierId === row.id), orderCount: row.orders?.[0]?.count ?? 0 })), total };
}
