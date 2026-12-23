import { ongoingApplicationStatuses } from "@/lib/application-groups";
import "server-only";
import { parsePageSize } from "@/lib/pagination";
import { audit } from "@/lib/audit";
import { getCurrentUser } from "@/lib/auth";
import { propertyScopeForPermission, propertyScopeIncludes, hasPermission } from "@/lib/permissions";
import type { ApplicationStatus } from "@/lib/database-types";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { readAllRelationRows, RELATION_PAGE_SIZE } from "@/lib/repositories/relation-pagination";

type Row = Record<string, any>;

function publicRelatedPerson(row:Row):Row { return row.protectedIdentity ? {id:row.id,firstName:"Skyddad",lastName:"person",protectedIdentity:true,email:null,phone:null} : row; }

function fail(operation: string, error: { code?: string } | null): never {
  throw new Error(`${operation} misslyckades (${error?.code ?? "database_error"}).`);
}

function groupBy(rows: Row[], key: string) {
  const grouped = new Map<string, Row[]>();
  for (const row of rows) {
    const id = String(row[key]);
    grouped.set(id, [...(grouped.get(id) ?? []), row]);
  }
  return grouped;
}

async function readAdminRelatedPeople(
  admin: ReturnType<typeof createAdminClient>,
  organizationId: string,
  personIds: string[],
  contact: "none" | "email" | "phone" = "email",
) {
  const data: Row[] = [];
  for (let index = 0; index < personIds.length; index += 100) {
    const ids = personIds.slice(index, index + 100);
    const pageResult = await readAllRelationRows((afterId) => {
      const people = admin.from("Person");
      const query = contact === "none"
        ? people.select("id,firstName,lastName,protectedIdentity")
        : contact === "phone"
          ? people.select("id,firstName,lastName,email,phone,protectedIdentity")
          : people.select("id,firstName,lastName,email,protectedIdentity");
      const page = query.eq("organizationId", organizationId).in("id", ids).order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? page : page.gt("id", afterId);
    });
    if (pageResult.error) return pageResult;
    data.push(...((pageResult.data ?? []) as unknown as Row[]));
  }
  return { data, error: null };
}

/** Same inclusive UTC calendar window as admin_dashboard_metrics. */
function dashboardMoveWindow(now = new Date()) {
  const end = new Date(now);
  end.setUTCDate(end.getUTCDate() + 30);
  return { today: now.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) };
}

export async function listAdminApiKeys(organizationId: string) {
  const { data, error } = await createAdminClient()
    .from("ApiKey")
    .select("id,name,keyPrefix,scopes,allowedIps,isActive,lastUsedAt,revokedAt,expiresAt,createdAt")
    .eq("organizationId", organizationId)
    .order("createdAt", { ascending: false })
    .limit(500);
  if (error) fail("API-nycklar", error);
  return (data ?? []) as unknown as Row[];
}

export async function listAdminImportJobs(organizationId: string, importType: string, status: string, offset: number, limit: number) {
  let query = createAdminClient()
    .from("ImportJob")
    .select("id,importType,status,totalRows,successRows,errorRows,skippedRows,startedAt,finishedAt,createdAt,sourceHash,finishReason,pausedAt", { count: "exact" })
    .eq("organizationId", organizationId)
    .eq("importType", importType);
  if (status === "PAUSED") query = query.eq("status","RUNNING").not("pausedAt","is",null);
  else if (status) query = query.eq("status", status);
  // Running jobs have no finish date. Among them surface the soonest expiry first.
  const { data, error, count } = await query.order("finishedAt",{ascending:false,nullsFirst:true})
    .order("sourceExpiresAt", { ascending: true, nullsFirst: false })
    .order("createdAt", { ascending: false }).order("id").range(offset,offset+limit-1);
  if (error) fail("Importjobb", error);
  return { items: (data ?? []) as unknown as Row[], total: count ?? 0 };
}

export async function listUnitsWithoutActiveContracts(organizationId: string) {
  const admin = createAdminClient();
  const { data: contractData, error: contractError } = await admin
    .from("Contract")
    .select("unitId")
    .eq("organizationId", organizationId)
    .in("status", ["ACTIVE", "SIGNED", "SENT_FOR_SIGNING", "PARTIALLY_SIGNED"])
    .limit(5000);
  if (contractError) fail("Aktiva avtal", contractError);
  const occupiedIds = [...new Set((contractData ?? []).map((row) => row.unitId).filter(Boolean))];
  let query = admin
    .from("Unit")
    .select("id,propertyId,unitNumber,apartmentNumber,type,status,address,postalCode,city,rent,availableFrom")
    .eq("organizationId", organizationId);
  if (occupiedIds.length > 0) query = query.not("id", "in", `(${occupiedIds.join(",")})`);
  const { data, error } = await query
    .order("unitNumber", { ascending: true })
    .order("id", { ascending: true })
    .limit(1000);
  if (error) fail("Lediga avtalsobjekt", error);
  return (data ?? []) as unknown as Row[];
}

export async function listAdminAuditEvents(organizationId: string, entityType?: string) {
  const admin = createAdminClient();
  let query = admin
    .from("AuditEvent")
    .select("id,userId,actorType,actorId,action,entityType,entityId,before,after,ip,correlationId,createdAt")
    .eq("organizationId", organizationId);
  if (entityType) query = query.eq("entityType", entityType);
  const { data, error } = await query
    .order("createdAt", { ascending: false })
    .order("id", { ascending: true })
    .limit(200);
  if (error) fail("Revisionslogg", error);
  const events = (data ?? []) as unknown as Row[];
  const userIds = [...new Set(events.map((event) => event.userId).filter(Boolean))];
  if (userIds.length === 0) return events.map((event) => ({ ...event, user: null }));
  const { data: userData, error: userError } = await admin
    .from("User")
    .select("id,email")
    .eq("organizationId", organizationId)
    .in("id", userIds);
  if (userError) fail("Revisionsaktörer", userError);
  const users = new Map((userData ?? []).map((user) => [user.id, user]));
  return events.map((event) => ({ ...event, user: users.get(event.userId) ?? null })) as Row[];
}

export async function listAdminProperties(organizationId: string, search?: string, propertyId?: string, page = 1, requestedPageSize = 50) {
  const pageSize = parsePageSize(requestedPageSize);
  let query = createAdminClient().from("Property")
    .select("id,name,designation,address,postalCode,city,municipality,yearBuilt,energyClass,emergencyPhone,status,publiclyListed,photoUrl,createdAt,updatedAt,unitCount:Unit!Unit_propertyId_fkey(count),buildingCount:Building!Building_propertyId_fkey(count)", { count: "exact" })
    .eq("organizationId", organizationId)
    .eq("unitCount.organizationId", organizationId).eq("buildingCount.organizationId", organizationId);
  if (search) query = query.ilike("name", `%${escapeAdminSearch(search)}%`);
  if (propertyId) query = query.eq("id", propertyId);
  const { data, error, count } = await query.order("city").order("name").order("id")
    .range(propertyId ? 0 : (page - 1) * pageSize, propertyId ? 0 : page * pageSize - 1);
  if (error && error.code !== "PGRST103") fail("Fastigheter", error);
  return {
    items: ((data ?? []) as unknown as Row[]).map(property => ({ ...property, _count: {
      units: Number(property.unitCount?.[0]?.count ?? 0), buildings: Number(property.buildingCount?.[0]?.count ?? 0),
    } })) as Row[], total: count ?? 0,
  };
}

export async function listAdminSuppliers(organizationId: string, activeOnly = false) {
  const admin = createAdminClient();
  let query = admin
    .from("Supplier")
    .select("id,name,orgNumber,email,phone,specialty,isActive,createdAt")
    .eq("organizationId", organizationId);
  if (activeOnly) query = query.eq("isActive", true);
  const { data, error } = await query.order("name", { ascending: true }).limit(500);
  if (error) fail("Entreprenörer", error);
  const suppliers = (data ?? []) as unknown as Row[];
  const ids = suppliers.map((supplier) => String(supplier.id));
  if (ids.length === 0 || activeOnly) return suppliers;
  const [{ data: users, error: userError }, { data: workOrders, error: workOrderError }] =
    await Promise.all([
      admin.from("User").select("id,supplierId,email").eq("organizationId", organizationId).in("supplierId", ids).limit(2000),
      admin.from("WorkOrder").select("id,supplierId").eq("organizationId", organizationId).in("supplierId", ids).limit(5000),
    ]);
  if (userError) fail("Entreprenörskonton", userError);
  if (workOrderError) fail("Entreprenörsarbetsorder", workOrderError);
  const userGroups = groupBy((users ?? []) as unknown as Row[], "supplierId");
  const workOrderGroups = groupBy((workOrders ?? []) as unknown as Row[], "supplierId");
  return suppliers.map((supplier) => ({
    ...supplier,
    users: userGroups.get(String(supplier.id)) ?? [],
    _count: { workOrders: workOrderGroups.get(String(supplier.id))?.length ?? 0 },
  })) as Row[];
}

async function workOrderRelations(workOrders: Row[], organizationId: string) {
  if (!workOrders.length) return [];
  const admin = createAdminClient();
  const requestIds = [...new Set(workOrders.map((row) => row.requestId).filter(Boolean))];
  const supplierIds = [...new Set(workOrders.map((row) => row.supplierId).filter(Boolean))];
  const workOrderIds = workOrders.map((row) => String(row.id));
  const [requestResult, supplierResult, documentResult] = await Promise.all([
    requestIds.length
      ? admin
          .from("MaintenanceRequest")
          .select("id,personId,unitId,propertyId,organizationId,requestNumber,contactPhone,preferredTime,masterKeyAllowed,petsInHome,room")
          .eq("organizationId", organizationId).in("id", requestIds)
      : Promise.resolve({ data: [], error: null }),
    supplierIds.length
      ? admin.from("Supplier").select("id,name").eq("organizationId", organizationId).in("id", supplierIds)
      : Promise.resolve({ data: [], error: null }),
    workOrderIds.length
      ? readAllRelationRows((afterId) => {
          const page = admin.from("Document").select("id,workOrderId,title").eq("organizationId", organizationId).in("workOrderId", workOrderIds).is("archivedAt", null).order("id").limit(RELATION_PAGE_SIZE);
          return afterId === null ? page : page.gt("id", afterId);
        })
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (requestResult.error) fail("Arbetsorderns felanmälan", requestResult.error);
  if (supplierResult.error) fail("Arbetsorderns entreprenör", supplierResult.error);
  if (documentResult.error) fail("Arbetsorderns dokument", documentResult.error);
  const requests = (requestResult.data ?? []) as unknown as Row[];
  const unitIds = [...new Set(requests.map((row) => row.unitId).filter(Boolean))];
  const { data: unitData, error: unitError } = unitIds.length
    ? await admin.from("Unit").select("id,address,city,organizationId").eq("organizationId", organizationId).in("id", unitIds)
    : { data: [], error: null };
  if (unitError) fail("Arbetsorderns objekt", unitError);
  const propertyIds = [...new Set(requests.filter(row=>!row.unitId).map(row=>row.propertyId).filter(Boolean))];
  const {data: propertyData,error:propertyError}=propertyIds.length ? await admin.from("Property").select("id,address,city,organizationId").eq("organizationId",organizationId).in("id",propertyIds) : {data:[],error:null};
  if(propertyError) fail("Arbetsorderns fastighet",propertyError);
  const personIds = [...new Set(requests.map(row => row.personId).filter(Boolean))];
  const people = personIds.length
    ? await admin.from("Person").select("id,protectedIdentity").eq("organizationId",organizationId).in("id",personIds)
    : { data: [], error: null };
  if (people.error) fail("Arbetsorderns kontakt", people.error);
  const protection = new Map<string,boolean>((people.data ?? []).map(row => [String(row.id), row.protectedIdentity !== false] as const));
  const propertyMap = new Map<string, Row>(((propertyData ?? []) as unknown as Row[]).map(row => [String(row.id), row] as const));
  const requestMap = new Map<string, Row>(
    requests.map((row) => [String(row.id), row] as const)
  );
  const unitMap = new Map<string, Row>(
    ((unitData ?? []) as unknown as Row[]).map((row) => [String(row.id), row] as const)
  );
  const supplierMap = new Map<string, Row>(
    ((supplierResult.data ?? []) as unknown as Row[]).map((row) => [String(row.id), row] as const)
  );
  const documents = groupBy((documentResult.data ?? []) as unknown as Row[], "workOrderId");
  return workOrders.map((workOrder) => {
    const request = requestMap.get(workOrder.requestId) as Row | undefined;
    return {
      ...workOrder,
      supplier: supplierMap.get(workOrder.supplierId) ?? null,
      request: request && request.organizationId===workOrder.organizationId ? { ...request, contactPhone: request.personId && protection.get(request.personId) !== false ? null : request.contactPhone, unit: unitMap.get(request.unitId)?.organizationId === workOrder.organizationId ? unitMap.get(request.unitId) : null, property: propertyMap.get(request.propertyId)?.organizationId===workOrder.organizationId ? propertyMap.get(request.propertyId) : null } : null,
      documents: documents.get(String(workOrder.id)) ?? [],
    };
  }) as Row[];
}

const WORK_ORDER_COLUMNS =
  "id,organizationId,requestId,supplierId,orderNumber,status,priority,title,description,accessInfo,scheduledAt,completedAt,timeReported,materialsUsed,cost,notes,invoiceReference,createdAt,updatedAt";

export async function listAdminWorkOrders(organizationId: string, page = 1) {
  const { data, error, count } = await createAdminClient()
    .from("WorkOrder")
    .select(WORK_ORDER_COLUMNS, {count:"exact"})
    .eq("organizationId", organizationId)
    .order("priority", { ascending: false })
    .order("createdAt", { ascending: false })
    .order("id").range((page-1)*50,page*50-1);
  if (error && error.code !== "PGRST103") fail("Arbetsorder", error);
  return {items:await workOrderRelations((data??[]) as unknown as Row[], organizationId),total:count??0};
}

export async function listContractorWorkOrders(supplierId: string, organizationId: string, page = 1) {
  const { data, error, count } = await createAdminClient()
    .from("WorkOrder")
    .select(WORK_ORDER_COLUMNS, {count:"exact"})
    .eq("supplierId", supplierId).eq("organizationId",organizationId)
    .order("priority", { ascending: false })
    .order("createdAt", { ascending: false })
    .order("id").range((page-1)*50,page*50-1);
  if (error && error.code !== "PGRST103") fail("Entreprenörens arbetsorder", error);
  return {items:await workOrderRelations((data??[]) as unknown as Row[], organizationId),total:count??0};
}

export async function getAdminListingPreview(organizationId: string, listingId: string, propertyIds: string[] | null) {
  if (propertyIds?.length === 0) return null;
  const admin = createAdminClient();
  const { data: listing, error: listingError } = await admin
    .from("Listing")
    .select("id,unitId,slug,title,description,category,status,publishAt,rent,price,moveInDate,applicationDeadline,contactName,contactEmail")
    .eq("organizationId", organizationId)
    .eq("id", listingId)
    .maybeSingle();
  if (listingError) fail("Förhandsvisning av annons", listingError);
  if (!listing) return null;

  let unitQuery = admin
    .from("Unit")
    .select("id,unitNumber,address,city,rooms,livingArea,rent,price,availableFrom")
    .eq("organizationId", organizationId)
    .eq("id", listing.unitId);
  if (propertyIds !== null) unitQuery = unitQuery.in("propertyId", propertyIds);
  const { data: unit, error: unitError } = await unitQuery.maybeSingle();
  if (unitError) fail("Annonsobjekt", unitError);
  return unit ? { listing, unit } : null;
}

export async function listAdminListings(
  organizationId: string,
  search: string | undefined,
  offset: number,
  limit: number,
  propertyIds: string[] | null,
  createPropertyIds: string[] | null,
  listingId?: string,
  filters: { status?: string; category?: string; unitId?: string; propertyId?: string; choiceUnitId?: string; choiceSearch?: string; choiceAddress?: boolean } = {},
) {
  if (propertyIds?.length === 0) return { listings: [], units: [], total: 0 };
  const admin = createAdminClient();
  let listingsQuery = admin
    .from("Listing")
    .select("id,unitId,title,description,slug,category,status,publishAt,publishedAt,applicationDeadline,moveInDate,rent,price,contactName,contactEmail,contactPhone,createdAt,updatedAt,scopeUnit:Unit!Listing_unitId_fkey!inner(propertyId),applicationCount:Application!Application_listingId_fkey(count),favoriteCount:Favorite!Favorite_listingId_fkey(count)", { count: "exact" })
    .eq("organizationId", organizationId);
  listingsQuery = listingsQuery.eq("applicationCount.organizationId", organizationId).eq("favoriteCount.organizationId", organizationId);
  if (!listingId) listingsQuery = listingsQuery.in("category", ["RENTAL","COMMERCIAL"]);
  if (search) listingsQuery = listingsQuery.ilike("title", `%${escapeAdminSearch(search)}%`);
  if (listingId) listingsQuery = listingsQuery.eq("id", listingId);
  if (filters.status) listingsQuery = listingsQuery.eq("status", filters.status);
  if (filters.category) listingsQuery = listingsQuery.eq("category", filters.category);
  if (filters.unitId) listingsQuery = listingsQuery.eq("unitId", filters.unitId);
  if (filters.propertyId) listingsQuery = listingsQuery.eq("scopeUnit.propertyId", filters.propertyId);
  if (propertyIds !== null) listingsQuery = listingsQuery.in("scopeUnit.propertyId", propertyIds);
  let unitOptionsQuery = admin.from("Unit")
    .select("id,propertyId,unitNumber,address,city,type,status,rent,price,description")
    .eq("organizationId", organizationId);
  // An explicitly selected, authorized source can be copied as a draft even
  // when its unit is not currently marketable. Publication keeps its state checks.
  unitOptionsQuery = unitOptionsQuery.in("type", ["APARTMENT","STUDENT","SHORT_TERM","COMMERCIAL","OFFICE","RETAIL","WAREHOUSE"]);
  if (!filters.choiceUnitId) unitOptionsQuery = unitOptionsQuery.in("status", ["NOT_PUBLISHED", "UPCOMING", "DRAFT", "PUBLISHED"]);
  if (createPropertyIds?.length) unitOptionsQuery = unitOptionsQuery.in("propertyId", createPropertyIds);
  if (filters.choiceUnitId) unitOptionsQuery = unitOptionsQuery.eq("id", filters.choiceUnitId);
  if (filters.choiceSearch) unitOptionsQuery = unitOptionsQuery.ilike(filters.choiceAddress ? "address" : "unitNumber", `%${escapeAdminSearch(filters.choiceSearch)}%`);
  const [{ data, error, count }, { data: unitOptions, error: unitOptionError }] = await Promise.all([
    listingsQuery
      .order("createdAt", { ascending: false })
      .order("id", { ascending: true })
      .range(offset, offset + limit - 1),
    createPropertyIds?.length === 0
      ? Promise.resolve({ data: [], error: null })
      : unitOptionsQuery.order("unitNumber", { ascending: true }).order("id", { ascending: true }).limit(50),
  ]);
  if (error && error.code !== "PGRST103") fail("Annonslista", error);
  if (unitOptionError) fail("Annonsobjekt", unitOptionError);
  const listings = (data ?? []) as unknown as Row[];
  const unitIds = [...new Set(listings.map((row) => row.unitId).filter(Boolean))];
  const [unitsResult, mediaResult] = await Promise.all([
    unitIds.length
      ? admin.from("Unit").select("id,propertyId,unitNumber,address,city,rent,price,status,type").eq("organizationId", organizationId).in("id", unitIds)
      : Promise.resolve({ data: [], error: null }),
    unitIds.length
      ? readAllRelationRows((afterId) => {
          const page = admin.from("UnitMedia").select("id,unitId,kind,url,caption,captionVersion,sortOrder,createdAt")
            .in("unitId", unitIds).order("id").limit(RELATION_PAGE_SIZE);
          return afterId === null ? page : page.gt("id", afterId);
        })
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (unitsResult.error) fail("Annonsens objekt", unitsResult.error);
  if (mediaResult.error) fail("Annonsmedia", mediaResult.error);
  const orderedMedia = (mediaResult.data ?? [])
    .sort((left, right) => left.sortOrder - right.sortOrder || left.createdAt.localeCompare(right.createdAt));
  const mediaByUnit = groupBy(orderedMedia.map(({ id, unitId, kind, url, caption, captionVersion, sortOrder }) => ({
    id, unitId, kind, url, caption, captionVersion, sortOrder,
  })), "unitId");
  const unitMap = new Map<string, Row>(
    ((unitsResult.data ?? []) as unknown as Row[]).map((row) => [
      String(row.id),
      { ...row, media: mediaByUnit.get(String(row.id)) ?? [] },
    ] as const)
  );
  return {
    listings: listings.map((listing) => ({
      ...listing,
      unit: unitMap.get(String(listing.unitId)) ?? null,
      _count: {
        applications: Number(listing.applicationCount?.[0]?.count ?? 0),
        favorites: Number(listing.favoriteCount?.[0]?.count ?? 0),
      },
    })) as Row[],
    units: (unitOptions ?? []) as unknown as Row[],
    total: count ?? 0,
  };
}

export async function listAdminApplications(
  organizationId: string,
  options: { listingId?: string; personId?: string; status?: ApplicationStatus | "active"; offset: number; limit: number; propertyIds: string[] | null },
) {
  if (options.propertyIds?.length === 0) return { applications: [], total: 0 };
  const admin = createAdminClient();
  const columns = "id,listingId,status,isInternalTransfer,desiredMoveInDate,employment,monthlyIncome,message,submittedAt,createdAt,updatedAt,scopeListing:Listing!Application_listingId_fkey!inner(scopeUnit:Unit!Listing_unitId_fkey!inner(propertyId))";
  let query = admin
    .from("Application")
    .select(options.personId ? `${columns},filteredMembers:ApplicationMember!inner(personId)` : columns, { count: "exact" })
    .eq("organizationId", organizationId);
  if (options.propertyIds !== null) query = query.in("scopeListing.scopeUnit.propertyId", options.propertyIds);
  if (options.personId) query = query.eq("filteredMembers.personId", options.personId);
  if (options.listingId) query = query.eq("listingId", options.listingId);
  if (options.status === "active") query = query.in("status", ongoingApplicationStatuses);
  else if (options.status) query = query.eq("status", options.status);
  const { data, error, count } = await query
    .order("createdAt", { ascending: false })
    .order("id", { ascending: true })
    .range(options.offset, options.offset + options.limit - 1);
  if (error && error.code !== "PGRST103") fail("Ansökningar", error);
  const applications = (data ?? []) as unknown as Row[];
  const ids = applications.map((row) => String(row.id));
  const listingIds = [...new Set(applications.map((row) => row.listingId).filter(Boolean))];
  const [listingResult, memberResult, offerResult] = await Promise.all([
    listingIds.length
      ? admin.from("Listing").select("id,unitId,title").eq("organizationId", organizationId).in("id", listingIds)
      : Promise.resolve({ data: [], error: null }),
    ids.length
      ? readAllRelationRows((afterId) => {
          const page = admin.from("ApplicationMember").select("id,applicationId,personId,role").in("applicationId", ids).order("id").limit(RELATION_PAGE_SIZE);
          return afterId === null ? page : page.gt("id", afterId);
        })
      : Promise.resolve({ data: [], error: null }),
    ids.length
      ? readAllRelationRows((afterId) => {
          const page = admin.from("Offer").select("id,applicationId,status,expiresAt,respondedAt,offeredStartDate").eq("organizationId", organizationId).in("applicationId", ids).order("id").limit(RELATION_PAGE_SIZE);
          return afterId === null ? page : page.gt("id", afterId);
        })
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (listingResult.error) fail("Ansökningarnas annonser", listingResult.error);
  if (memberResult.error) fail("Ansökningsmedlemmar", memberResult.error);
  if (offerResult.error) fail("Ansökningserbjudanden", offerResult.error);
  const listings = (listingResult.data ?? []) as unknown as Row[];
  const unitIds = [...new Set(listings.map((row) => row.unitId).filter(Boolean))];
  const members = (memberResult.data ?? []) as unknown as Row[];
  const personIds = [...new Set(members.map((row) => row.personId).filter(Boolean))];
  const [unitResult, personResult] = await Promise.all([
    unitIds.length
      ? admin.from("Unit").select("id,propertyId,address,unitNumber").eq("organizationId", organizationId).in("id", unitIds)
      : Promise.resolve({ data: [], error: null }),
    personIds.length
      ? readAdminRelatedPeople(admin, organizationId, personIds, "phone")
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (unitResult.error) fail("Ansökningarnas objekt", unitResult.error);
  if (personResult.error) fail("Ansökningspersoner", personResult.error);
  const unitMap = new Map<string, Row>(
    ((unitResult.data ?? []) as unknown as Row[]).map((row) => [String(row.id), row] as const)
  );
  const listingMap = new Map<string, Row>(
    listings.map((row) => [
      String(row.id),
      { ...row, unit: unitMap.get(String(row.unitId)) ?? null },
    ] as const)
  );
  const personMap = new Map<string, Row>(
    ((personResult.data ?? []) as unknown as Row[]).map((row) => [String(row.id), publicRelatedPerson(row)] as const)
  );
  const hydratedMembers = members.map((row) => ({
    ...row,
    person: personMap.get(String(row.personId)) ?? null,
  })) as Row[];
  const memberGroups = groupBy(hydratedMembers, "applicationId");
  const offerGroups = groupBy((offerResult.data ?? []) as unknown as Row[], "applicationId");
  return {
    applications: applications.map((application) => ({
      ...application,
      listing: listingMap.get(String(application.listingId)) ?? null,
      members: memberGroups.get(String(application.id)) ?? [],
      offers: offerGroups.get(String(application.id)) ?? [],
    })) as Row[],
    total: count ?? 0,
  };
}

export async function getAdminApplicationDetail(applicationId: string) {
  const user = await getCurrentUser();
  if (!user?.organizationId) return null;
  const propertyIds = propertyScopeForPermission(user, "applications", "read");
  if (propertyIds?.length === 0) return null;

  const admin = createAdminClient();
  let query = admin.from("Application")
    .select("id,listingId,mainApplicantPersonId,status,isInternalTransfer,desiredMoveInDate,currentHousing,currentLandlord,employment,employer,employmentType,monthlyIncome,otherIncome,references,pets,vehicles,specialNeeds,message,submittedAt,scopeListing:Listing!Application_listingId_fkey!inner(scopeUnit:Unit!Listing_unitId_fkey!inner(propertyId))")
    .eq("organizationId", user.organizationId)
    .eq("id", applicationId);
  if (propertyIds !== null) query = query.in("scopeListing.scopeUnit.propertyId", propertyIds);
  const { data: application, error } = await query.maybeSingle();
  if (error) fail("Ansökningsdetaljer", error);
  if (!application) return null;

  const [listing, person, supplements, membership, offers] = await Promise.all([
    admin.from("Listing").select("title")
      .eq("organizationId", user.organizationId).eq("id", application.listingId).maybeSingle(),
    application.mainApplicantPersonId
      ? admin.from("Person").select("id,firstName,lastName,email,phone,protectedIdentity")
        .eq("organizationId", user.organizationId).eq("id", application.mainApplicantPersonId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    readAllRelationRows(afterId => {
      const page = admin.from("ApplicationStatusEvent").select("id,fromStatus,toStatus,comment,createdAt")
        .eq("applicationId", application.id)
        .or("toStatus.eq.NEEDS_SUPPLEMENT,and(fromStatus.eq.NEEDS_SUPPLEMENT,toStatus.eq.UNDER_REVIEW,changedByUserId.is.null)")
        .not("comment", "is", null).order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? page : page.gt("id", afterId);
    }),
    readAllRelationRows(afterId => {
      const page = admin.from("ApplicationMember").select("id,personId,role").eq("applicationId",application.id).order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? page : page.gt("id", afterId);
    }),
    readAllRelationRows(afterId => {
      const page = admin.from("Offer").select("id,status,expiresAt,offeredStartDate,respondedAt,createdAt")
        .eq("organizationId", user.organizationId).eq("applicationId", application.id).order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? page : page.gt("id", afterId);
    }),
  ]);
  if (listing.error) fail("Ansökningens annons", listing.error);
  if (person.error) fail("Ansökningens huvudsökande", person.error);
  if (supplements.error) fail("Ansökningskompletteringar", supplements.error);
  if(membership.error) fail("Ansökningsmedlemmar",membership.error);
  if (offers.error) fail("Ansökningens erbjudanden", offers.error);
  const members=(membership.data??[]) as unknown as Row[];
  const memberIds=[...new Set(members.map(m=>String(m.personId)))];
  const result=await readAdminRelatedPeople(admin,user.organizationId,memberIds,"none");
  if(result.error) fail("Ansökningsmedlemmarnas personer",result.error);
  const people=new Map<string,Row>(((result.data??[]) as unknown as Row[]).map(p=>[String(p.id),publicRelatedPerson(p)] as const));
  const main=person.data?publicRelatedPerson(person.data as unknown as Row):null;
  const byTime = (a: {createdAt: string; id: string}, b: {createdAt: string; id: string}) =>
    Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id);
  const supplementRows = [...(supplements.data ?? [])].sort(byTime);
  const offerRows = [...(offers.data ?? [])].sort((a,b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.id.localeCompare(b.id));
  return { application, title: listing.data?.title ?? "Ansökan", person: main, members:members.map(m=>({...m,person:people.get(String(m.personId))??null})) as Row[], supplements: supplementRows, offers: offerRows };
}

const moveInWorklists = ["move_in_30_days", "move_in_overdue", "move_in_unbooked", "move_in_time_passed", "move_in_completed", "move_in_waiting_activation"];
const moveInRelation = "moveInWork:MoveInCase!inner(status)";
const stockholmCalendarDay = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Stockholm", year: "numeric", month: "2-digit", day: "2-digit",
});

function filterMoveInWorklist(query: any, status: string, organizationId: string, now = new Date()) {
  if (status === "move_in_waiting_activation") return query.eq("status", "SIGNED");
  const cases = query.eq("moveInWork.organizationId", organizationId);
  if (status === "move_in_completed") return cases.eq("moveInWork.status", "COMPLETED");
  const today = stockholmCalendarDay.format(now);
  const open = cases.eq("status", "ACTIVE").in("moveInWork.status", ["PENDING", "IN_PROGRESS"]);
  if (status === "move_in_unbooked") return open.is("moveInWork.scheduledAt", null);
  if (status === "move_in_time_passed") return open.lt("moveInWork.scheduledAt", now.toISOString());
  if (status === "move_in_overdue") return open.lt("startDate", today);
  const upperBound = new Date(today + "T00:00:00Z");
  upperBound.setUTCDate(upperBound.getUTCDate() + 31);
  return open.gte("startDate", today).lt("startDate", upperBound.toISOString().slice(0, 10));
}

export async function listAdminContracts(organizationId: string, status?: string, page = 1, personId?: string, contractId?: string, requestedPageSize = 50) {
  const pageSize = parsePageSize(requestedPageSize);
  const admin = createAdminClient();
  const moveInWorklist = status != null && moveInWorklists.includes(status);
  const projection = ["id,unitId,contractNumber,type,status,version,startDate,endDate,confirmedTerminationEndsOn,noticePeriodMonths,rent,deposit,isImported,createdAt,updatedAt,landlordCountersignedAt"];
  if (personId) projection.push("matchingParty:ContractParty!inner(personId)");
  if (moveInWorklist && status !== "move_in_waiting_activation") projection.push(moveInRelation);

  let query = admin.from("Contract").select(projection.join(","), { count: "exact" })
    .eq("organizationId", organizationId);
  if (contractId) query = query.eq("id", contractId);
  if (personId) query = query.eq("matchingParty.personId", personId);
  if (moveInWorklist && status) query = filterMoveInWorklist(query, status, organizationId);
  else if (status === "awaiting_signature") query = query.in("status", ["SENT_FOR_SIGNING", "PARTIALLY_SIGNED"]);
  else if (status && ["DRAFT","INTERNAL_REVIEW","APPROVED","SENT_FOR_SIGNING","PARTIALLY_SIGNED","SIGNED","ACTIVE","TERMINATED","ENDED","RESCINDED","ARCHIVED"].includes(status)) query = query.eq("status", status);
  const { data, error, count } = await query.order(moveInWorklist ? "startDate" : "createdAt", {
    ascending: moveInWorklist && status !== "move_in_completed",
  }).order("id").range((page - 1) * pageSize, page * pageSize - 1);
  if (error && error.code !== "PGRST103") fail("Avtalsadministration", error);
  const contracts = (data ?? []) as unknown as Row[];
  const ids = contracts.map((row) => String(row.id));
  const unitIds = [...new Set(contracts.map((row) => row.unitId).filter(Boolean))];
  const [unitResult, partyResult, referenceResult, moveInResult] = await Promise.all([
    unitIds.length
      ? admin.from("Unit").select("id,unitNumber,address").eq("organizationId", organizationId).in("id", unitIds)
      : Promise.resolve({ data: [], error: null }),
    ids.length
      ? readAllRelationRows((afterId) => {
          const page = admin.from("ContractParty").select("id,contractId,personId,role,signedAt,requiredSignature").in("contractId", ids).order("id").limit(RELATION_PAGE_SIZE);
          return afterId === null ? page : page.gt("id", afterId);
        })
      : Promise.resolve({ data: [], error: null }),
    ids.length
      ? readAllRelationRows((afterId) => {
          const page = admin.from("ExternalReference").select("id,contractId,externalSystem,externalId,syncStatus,lastSyncedAt").eq("organizationId", organizationId).in("contractId", ids).order("id").limit(RELATION_PAGE_SIZE);
          return afterId === null ? page : page.gt("id", afterId);
        })
      : Promise.resolve({ data: [], error: null }),
    ids.length
      ? admin.from("MoveInCase").select("id,contractId,status,completedAt,updatedAt,scheduledAt,meetingPlace,nextStep,actualMoveInDate:checklist->>actualMoveInDate")
        .eq("organizationId", organizationId).in("contractId", ids)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (unitResult.error) fail("Avtalsobjekt", unitResult.error);
  if (partyResult.error) fail("Avtalsparter", partyResult.error);
  if (moveInResult.error) fail("Avtalens inflyttningar", moveInResult.error);
  if (referenceResult.error) fail("Avtalsreferenser", referenceResult.error);
  const parties = (partyResult.data ?? []) as unknown as Row[];
  const personIds = [...new Set(parties.map((row) => row.personId).filter(Boolean))];
  const { data: personData, error: personError } = personIds.length
    ? await readAdminRelatedPeople(admin, organizationId, personIds)
    : { data: [], error: null };
  if (personError) fail("Avtalspersoner", personError);
  const unitMap = new Map<string, Row>(
    ((unitResult.data ?? []) as unknown as Row[]).map((row) => [String(row.id), row] as const)
  );
  const personMap = new Map<string, Row>(
    ((personData ?? []) as unknown as Row[]).map((row) => [String(row.id), publicRelatedPerson(row)] as const)
  );
  const partyGroups = groupBy(parties.map((row) => ({
    ...row,
    person: personMap.get(String(row.personId)) ?? null,
  })) as Row[], "contractId");
  const referenceGroups = groupBy((referenceResult.data ?? []) as unknown as Row[], "contractId");
  const moveIns = new Map((moveInResult.data ?? []).map((row) => [row.contractId, row] as const));
  return { items: contracts.map((contract) => ({
    ...contract,
    moveIn: moveIns.get(contract.id) ?? null,
    unit: unitMap.get(String(contract.unitId)) ?? null,
    parties: partyGroups.get(String(contract.id)) ?? [],
    externalReferences: referenceGroups.get(String(contract.id)) ?? [],
  })) as Row[], total: count ?? 0 };
}

const overdueInvoiceView = "admin_overdue_invoices";

export async function listAdminInvoices(organizationId: string, status?: string, page = 1, personId?: string, invoiceId?: string, requestedPageSize = 50) {
  const pageSize = parsePageSize(requestedPageSize);
  const admin = createAdminClient();
  const allOverdue = status === "overdue_group";
  let query = admin
    .from(allOverdue ? overdueInvoiceView : "Invoice")
    .select("id,personId,contractId,invoiceNumber,status,invoiceDate,dueDate,totalAmount,paidAmount,currency,isCreditNote,createdAt,updatedAt", { count: "exact" })
    .eq("organizationId", organizationId);
  if (invoiceId) query = query.eq("id", invoiceId);
  if (personId) query = query.eq("personId", personId);
  if (status && ["DRAFT", "SENT", "PARTIALLY_PAID", "PAID", "OVERDUE", "REMINDED", "COLLECTION", "CREDITED", "CANCELLED", "DISPUTED"].includes(status)) {
    query = query.eq("status", status);
  }
  const { data, error, count } = await query.order("invoiceDate", { ascending: false }).order("id").range((page - 1) * pageSize, page * pageSize - 1);
  if (error && error.code !== "PGRST103") fail("Fakturaadministration", error);
  const invoices = (data ?? []) as unknown as Row[];
  const ids = invoices.map((row) => String(row.id));
  const personIds = [...new Set(invoices.map((row) => row.personId).filter(Boolean))];
  const contractIds = [...new Set(invoices.map((row) => row.contractId).filter(Boolean))];
  const [personResult, contractResult, referenceResult] = await Promise.all([
    personIds.length
      ? admin.from("Person").select("id,firstName,lastName,protectedIdentity").eq("organizationId", organizationId).in("id", personIds)
      : Promise.resolve({ data: [], error: null }),
    contractIds.length
      ? admin.from("Contract").select("id,contractNumber").eq("organizationId", organizationId).in("id", contractIds)
      : Promise.resolve({ data: [], error: null }),
    ids.length
      ? readAllRelationRows((afterId) => {
          const page = admin.from("ExternalReference").select("id,invoiceId,externalSystem,externalId,syncStatus,lastSyncedAt").eq("organizationId", organizationId).in("invoiceId", ids).order("id").limit(RELATION_PAGE_SIZE);
          return afterId === null ? page : page.gt("id", afterId);
        })
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (personResult.error) fail("Fakturakunder", personResult.error);
  if (contractResult.error) fail("Fakturaavtal", contractResult.error);
  if (referenceResult.error) fail("Fakturareferenser", referenceResult.error);
  const persons = new Map<string, Row>(
    ((personResult.data ?? []) as unknown as Row[]).map((row) => [String(row.id), publicRelatedPerson(row)] as const)
  );
  const contracts = new Map<string, Row>(
    ((contractResult.data ?? []) as unknown as Row[]).map((row) => [String(row.id), row] as const)
  );
  const references = groupBy((referenceResult.data ?? []) as unknown as Row[], "invoiceId");
  return { items: invoices.map((invoice) => ({
    ...invoice,
    person: persons.get(String(invoice.personId)) ?? null,
    contract: contracts.get(String(invoice.contractId)) ?? null,
    externalReferences: references.get(String(invoice.id)) ?? [],
  })) as Row[], total: count ?? 0 };
}

export async function listAdminMaintenance(
  organizationId: string,
  status: "open" | "closed" | "all" | "follow_up",
  offset: number,
  limit: number,
  requestId?: string,
  filters: { search?: string; exactStatus?: string; priority?: string; category?: string; oldest?: boolean; sort?: "urgent" | "newest" | "oldest"; propertyId?: string; unitId?: string; personId?: string; unreadOnly?: boolean; due?: string } = {},
) {
  const user = await getCurrentUser();
  if (!user?.organizationId || user.organizationId !== organizationId) throw new Error("Behörighet saknas.");
  const admin = createAdminClient();
  const client = await createServerSupabaseClient();
  const queueParams = {
    p_filters: { ...filters, status, ...(requestId ? { requestId } : {}) },
    p_offset: offset,
    p_limit: limit,
  };
  const [firstResult, suppliers] = await Promise.all([
    client.rpc("current_staff_maintenance_queue", queueParams),
    listAdminSuppliers(organizationId, true),
  ]);
  let queueResult = firstResult;
  // A focused case read without a person filter has no audit writes to replay.
  if (requestId && !filters.personId && queueResult.error &&
      ([0, 502, 503, 504].includes(queueResult.status) || queueResult.error.code === "57014")) {
    queueResult = await client.rpc("current_staff_maintenance_queue", queueParams);
  }
  if (queueResult.error) {
    console.error("FaddeBo maintenance queue read failed", { status: queueResult.status, code: queueResult.error.code || undefined });
    fail("Felanmälansadministration", queueResult.error);
  }
  const result = queueResult.data as { items: Row[]; total: number };
  const requests = result.items;
  const ids = requests.map((row) => String(row.id));
  const unitIds = [...new Set(requests.map((row) => row.unitId).filter(Boolean))];
  const propertyIds = [...new Set(requests.filter((row) => !row.unitId).map((row) => row.propertyId).filter(Boolean))];
  const personIds = [...new Set(requests.map((row) => row.personId).filter(Boolean))];
  const [unitResult, propertyResult, personResult, workOrderResult, documentResult] = await Promise.all([
    unitIds.length
      ? admin.from("Unit").select("id,address,city,unitNumber").eq("organizationId", organizationId).in("id", unitIds)
      : Promise.resolve({ data: [], error: null }),
    propertyIds.length
      ? admin.from("Property").select("id,address,city").eq("organizationId", organizationId).in("id", propertyIds)
      : Promise.resolve({ data: [], error: null }),
    personIds.length
      ? admin.from("Person").select("id,firstName,lastName,email,phone,protectedIdentity").eq("organizationId", organizationId).in("id", personIds)
      : Promise.resolve({ data: [], error: null }),
    ids.length
      ? readAllRelationRows((afterId) => {
          const page = admin.from("WorkOrder").select("id,requestId,orderNumber,status,supplierId,scheduledAt,priority").eq("organizationId", organizationId).in("requestId", ids).order("id").limit(RELATION_PAGE_SIZE);
          return afterId === null ? page : page.gt("id", afterId);
        })
      : Promise.resolve({ data: [], error: null }),
    ids.length
      ? readAllRelationRows((afterId) => {
          const page = admin.from("Document").select("id,maintenanceRequestId,title,fileName,mimeType,sizeBytes,storageKey,createdAt").eq("organizationId", organizationId).in("maintenanceRequestId", ids).is("archivedAt", null).order("id").limit(RELATION_PAGE_SIZE);
          return afterId === null ? page : page.gt("id", afterId);
        })
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (unitResult.error) fail("Felanmälansobjekt", unitResult.error);
  if (propertyResult.error) fail("Felanmälansfastigheter", propertyResult.error);
  if (personResult.error) fail("Felanmälanspersoner", personResult.error);
  if (workOrderResult.error) fail("Felanmälansarbetsorder", workOrderResult.error);
  if (documentResult.error) fail("Felanmälansbilagor", documentResult.error);
  const units = new Map<string, Row>(
    ((unitResult.data ?? []) as unknown as Row[]).map((row) => [String(row.id), row] as const)
  );
  const properties = new Map((propertyResult.data ?? []).map((row) => [row.id, row] as const));
  const persons = new Map<string, Row>(
    ((personResult.data ?? []) as unknown as Row[]).map((row) => [String(row.id), publicRelatedPerson(row)] as const)
  );
  const workOrders = groupBy((workOrderResult.data ?? []) as unknown as Row[], "requestId");
  const signedDocuments = (documentResult.data ?? []) as unknown as Row[];
  const documents = groupBy(signedDocuments, "maintenanceRequestId");
  return {
    requests: requests.map((request) => ({
      ...request,
      unit: units.get(String(request.unitId)) ?? null,
      property: properties.get(String(request.propertyId)) ?? null,
      person: persons.get(String(request.personId)) ?? null,
      contactPhone: persons.get(String(request.personId))?.protectedIdentity ? null : request.contactPhone,
      workOrders: workOrders.get(String(request.id)) ?? [],
      attachments: documents.get(String(request.id)) ?? [],
    })) as Row[],
    suppliers,
    total: result.total,
  };
}

const unitsOpenForApplication = "admin_units_open_for_application";

export async function listAdminUnits(organizationId: string, status?: string, page = 1, filters: { propertyId?: string; unitNumber?: string; address?: string; unitId?: string } = {}, requestedPageSize = 50) {
  const pageSize = parsePageSize(requestedPageSize);
  const admin = createAdminClient();
  const available = status === "available";
  const unitRows = available
    ? (await createServerSupabaseClient()).from(unitsOpenForApplication)
    : admin.from("Unit");
  let query = unitRows
    .select("id,propertyId,unitNumber,apartmentNumber,type,status,address,postalCode,city,rent,price,availableFrom,createdAt,updatedAt", {count:"exact"})
    .eq("organizationId", organizationId);
  if (!available) {
    if (!filters.unitId) query = query.in("type", ["APARTMENT","STUDENT","SHORT_TERM","COMMERCIAL","OFFICE","RETAIL","WAREHOUSE"]).not("status","in","(FOR_SALE,BIDDING,SOLD)");
    if (status === "not_rented") query = query.neq("status", "RENTED");
    else if (status) query = query.eq("status", status);
  }
  if (filters.propertyId) query = query.eq("propertyId", filters.propertyId);
  if (filters.unitId) query = query.eq("id", filters.unitId);
  if (filters.unitNumber) query = query.ilike("unitNumber", `%${escapeAdminSearch(filters.unitNumber)}%`);
  if (filters.address) query = query.ilike("address", `%${escapeAdminSearch(filters.address)}%`);
  const [{ data, error, count }, { data: propertyData, error: propertyError }] = await Promise.all([
    query
      .order("unitNumber", { ascending: true })
      .order("id", { ascending: true })
      .range((page-1)*pageSize,page*pageSize-1),
    listUnitPropertyChoices(organizationId),
  ]);
  if (error && error.code !== "PGRST103") fail("Objektadministration", error);
  if (propertyError) fail("Objektfastigheter", propertyError);
  const units = (data ?? []) as unknown as Row[];
  const unitIds = units.map((row) => String(row.id));
  const { data: contractData, error: contractError } = unitIds.length
    ? await readAllRelationRows((afterId) => {
        const page = admin.from("admin_current_unit_contracts").select("id,unitId,contractNumber")
          .eq("organizationId", organizationId).in("unitId", unitIds)
          .order("id").limit(RELATION_PAGE_SIZE);
        return afterId === null ? page : page.gt("id", afterId);
      })
    : { data: [], error: null };
  if (contractError) fail("Objektens gällande avtal", contractError);
  const contracts = (contractData ?? []) as unknown as Row[];
  const contractIds = contracts.map((row) => String(row.id));
  const parties: Row[] = [];
  for (let index = 0; index < contractIds.length; index += 100) {
    const ids = contractIds.slice(index, index + 100);
    const { data: partyData, error: partyError } = await readAllRelationRows((afterId) => {
      const page = admin.from("ContractParty").select("id,contractId,personId,role")
        .in("contractId", ids).in("role", ["TENANT", "CO_TENANT"]).order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? page : page.gt("id", afterId);
    });
    if (partyError) fail("Objektens avtalsparter", partyError);
    parties.push(...((partyData ?? []) as unknown as Row[]));
  }
  const personIds = [...new Set(parties.map((row) => row.personId).filter(Boolean))];
  const { data: personData, error: personError } = await readAdminRelatedPeople(admin, organizationId, personIds, "none");
  if (personError) fail("Objektens hyresgäster", personError);
  const persons = new Map<string, Row>(
    ((personData ?? []) as unknown as Row[]).map((row) => [String(row.id), publicRelatedPerson(row)] as const)
  );
  const hydratedParties = parties.map((row) => ({
    ...row,
    person: persons.get(String(row.personId)) ?? null,
  })) as Row[];
  const partyGroups = groupBy(hydratedParties, "contractId");
  const hydratedContracts = contracts.map((row) => ({
    ...row,
    parties: partyGroups.get(String(row.id)) ?? [],
  })) as Row[];
  const contractGroups = groupBy(hydratedContracts, "unitId");
  const properties = new Map<string, Row>(
    ((propertyData ?? []) as unknown as Row[]).map((row) => [String(row.id), row] as const)
  );
  return {
    units: units.map((unit) => ({
      ...unit,
      property: properties.get(String(unit.propertyId)) ?? null,
      contracts: contractGroups.get(String(unit.id)) ?? [],
    })) as Row[],
    properties: (propertyData ?? []) as unknown as Row[],
    total: count ?? 0,
  };
}

export async function listAdminTerminations(organizationId: string, page = 1, upcoming = false, requestedPageSize = 50) {
  const pageSize = parsePageSize(requestedPageSize);
  const admin = createAdminClient();
  let query = admin
    .from("Termination")
    .select("id,contractId,requestedByPersonId,requestedAt,desiredMoveOutDate,earliestEndDate,effectiveEndDate,status,version,reason,isInternalTransfer,createdAt", { count: "exact" })
    .eq("organizationId", organizationId);
  if (upcoming) {
    const { today, endDate } = dashboardMoveWindow();
    query = query.gte("effectiveEndDate", today).lte("effectiveEndDate", endDate).neq("status", "CANCELLED");
  }
  const { data, error, count } = await query
    .order("requestedAt", { ascending: false }).order("id").range((page - 1) * pageSize, page * pageSize - 1);
  if (error && error.code !== "PGRST103") fail("Uppsägningar", error);
  const rows = (data ?? []) as unknown as Row[];
  const contractIds = [...new Set(rows.map((row) => row.contractId).filter(Boolean))];
  const personIds = [...new Set(rows.map((row) => row.requestedByPersonId).filter(Boolean))];
  const [contractResult, personResult, moveOutResult] = await Promise.all([
    contractIds.length
      ? admin.from("Contract").select("id,unitId,contractNumber").eq("organizationId", organizationId).in("id", contractIds)
      : Promise.resolve({ data: [], error: null }),
    personIds.length
      ? admin.from("Person").select("id,firstName,lastName,protectedIdentity").eq("organizationId", organizationId).in("id", personIds)
      : Promise.resolve({ data: [], error: null }),
    rows.length
      ? admin.from("MoveOutCase").select("id,terminationId,status,completedAt")
        .eq("organizationId", organizationId).in("terminationId", rows.map((row) => row.id))
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (moveOutResult.error) fail("Uppsägningarnas avflyttningar", moveOutResult.error);
  if (contractResult.error) fail("Uppsägningarnas avtal", contractResult.error);
  if (personResult.error) fail("Uppsägningarnas personer", personResult.error);
  const contracts = (contractResult.data ?? []) as unknown as Row[];
  const unitIds = [...new Set(contracts.map((row) => row.unitId).filter(Boolean))];
  const { data: unitData, error: unitError } = unitIds.length
    ? await admin.from("Unit").select("id,propertyId,status,unitNumber,address").eq("organizationId", organizationId).in("id", unitIds)
    : { data: [], error: null };
  if (unitError) fail("Uppsägningarnas objekt", unitError);
  const units = new Map<string, Row>(
    ((unitData ?? []) as unknown as Row[]).map((row) => [String(row.id), row] as const)
  );
  const contractMap = new Map<string, Row>(
    contracts.map((row) => [
      String(row.id),
      { ...row, unit: units.get(String(row.unitId)) ?? null },
    ] as const)
  );
  const persons = new Map<string, Row>(
    ((personResult.data ?? []) as unknown as Row[]).map((row) => [String(row.id), publicRelatedPerson(row)] as const)
  );
  const moveOuts = new Map((moveOutResult.data ?? []).map((row) => [row.terminationId, row] as const));
  return { items: rows.map((row) => ({
    ...row,
    moveOut: moveOuts.get(row.id) ?? null,
    contract: contractMap.get(String(row.contractId)) ?? null,
    requestedBy: persons.get(String(row.requestedByPersonId)) ?? null,
  })) as Row[], total: count ?? 0 };
}

function escapeAdminSearch(search: string) {
  return search.trim().replace(/[\\%_]/g, (character) => `\\${character}`);
}

/** Person-specific navigation must respect the same protected-person boundary as the person card. */
export async function canFilterAdminPerson(organizationId: string, personId: string) {
  const user = await getCurrentUser();
  if (!user || user.organizationId !== organizationId || propertyScopeForPermission(user, "persons", "read") !== null) return false;
  const { data, error } = await createAdminClient().from("Person")
    .select("id,protectedIdentity").eq("organizationId", organizationId).eq("id", personId).maybeSingle();
  if (error) fail("Personfilter", error);
  if (!data) return false;
  if (data.protectedIdentity) {
    if (!user.roleSlugs.includes("superadmin")) return false;
    await audit({ organizationId, userId: user.id, action: "protected_person_view", entityType: "person", entityId: personId });
  }
  return true;
}

export async function getAdminPersonDetail(personId: string, applicationPage = 1, requestedPageSize = 50, messagePage = 1) {
  const pageSize = parsePageSize(requestedPageSize);
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(personId)) return null;
  const user = await getCurrentUser();
  if (!user?.organizationId || propertyScopeForPermission(user, "persons", "read") !== null) return null;

  const { data: person, error } = await createAdminClient().from("Person")
    .select("id,firstName,lastName,email,phone,address,postalCode,city,companyName,isCompany,protectedIdentity")
    .eq("organizationId", user.organizationId).eq("id", personId).maybeSingle();
  if (error) fail("Personuppgifter", error);
  if (!person) return null;
  if (person.protectedIdentity) {
    if (!user.roleSlugs.includes("superadmin")) return null;
    await audit({
      organizationId: user.organizationId, userId: user.id, action: "protected_person_view",
      entityType: "person", entityId: personId,
    });
  }
  const readScope = propertyScopeForPermission(user, "applications", "read");
  const admin = createAdminClient();
  const organizationId = user.organizationId;
  const canRead = (resource: "contracts" | "invoices" | "maintenance") => propertyScopeForPermission(user, resource, "read") === null;
  const [history, contracts, invoices, maintenance, account, invitation, roles, references, communication, openInvoices, resident] = await Promise.all([
    readScope?.length === 0 ? null : listAdminApplications(organizationId, {
      personId, propertyIds: readScope, offset: (applicationPage - 1) * pageSize, limit: pageSize,
    }),
    canRead("contracts") ? admin.from("Contract").select("id,contractNumber,status,startDate,endDate,confirmedTerminationEndsOn,unitId,unit:Unit!Contract_unitId_fkey(address,unitNumber),matchingParty:ContractParty!inner(personId)", { count: "exact" }).eq("organizationId", organizationId).eq("matchingParty.personId", personId).order("createdAt", { ascending: false }).order("id").limit(10) : null,
    canRead("invoices") ? admin.from("Invoice").select("id,invoiceNumber,status,dueDate,totalAmount,paidAmount,currency", { count: "exact" }).eq("organizationId", organizationId).eq("personId", personId).order("dueDate", { ascending: false }).order("id").limit(10) : null,
    canRead("maintenance") ? admin.from("MaintenanceRequest").select("id,requestNumber,title,status,createdAt", { count: "exact" }).eq("organizationId", organizationId).eq("personId", personId).order("createdAt", { ascending: false }).order("id").limit(10) : null,
    admin.from("User").select("id,email,emailVerifiedAt,isActive,lastLoginAt").eq("organizationId", organizationId).eq("personId", personId).maybeSingle(),
    admin.from("Invitation").select("id,expiresAt,acceptedAt,revokedAt,lockedAt,createdAt").eq("organizationId", organizationId).eq("personId", personId).order("createdAt", { ascending: false }).order("id").limit(1).maybeSingle(),
    admin.from("PersonRole").select("role").eq("personId", personId),
    admin.from("ExternalReference").select("id,externalSystem,externalId").eq("organizationId", organizationId).eq("entityType", "customer").eq("personId", personId).order("externalSystem"),
    hasPermission(user.permissions, "messages", "read") ? admin.from("Message").select("id,subject,body,createdAt,readAt,senderPersonId,recipientPersonId", { count: "exact" }).eq("organizationId", organizationId).or(`senderPersonId.eq.${personId},recipientPersonId.eq.${personId}`).order("createdAt", { ascending: false }).order("id").range((messagePage - 1) * pageSize, messagePage * pageSize - 1) : null,
    canRead("invoices") ? readAllRelationRows(afterId => {
      const query = admin.from("Invoice").select("id,totalAmount,paidAmount,currency").eq("organizationId", organizationId).eq("personId", personId).eq("isCreditNote", false).in("status", ["SENT", "PARTIALLY_PAID", "OVERDUE", "REMINDED", "COLLECTION", "DISPUTED"]).order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? query : query.gt("id", afterId);
    }) : null,
    !person.email && !person.protectedIdentity && hasPermission(user.permissions,"persons","update") ?
      admin.from("ContractParty").select("id,contract:Contract!ContractParty_contractId_fkey!inner(id)")
        .eq("personId",personId).in("role",["TENANT","CO_TENANT"]).eq("contract.organizationId",organizationId)
        .eq("contract.current_tenancy",true).limit(1).maybeSingle() : null,
  ]);
  if (resident?.error) fail("Aktuellt boende", resident.error);
  if (contracts?.error) fail("Personens avtal", contracts.error);
  if (invoices?.error) fail("Personens fakturor", invoices.error);
  if (maintenance?.error) fail("Personens felanmälningar", maintenance.error);
  for (const result of [account, invitation, roles, references, communication, openInvoices]) {
    if (result?.error) fail("Personkortets uppgifter", result.error);
  }
  return {
    person, history, isResident: Boolean(resident?.data), account: account.data, invitation: invitation.data, roles: roles.data ?? [], references: references.data ?? [],
    communication: communication ? { items: communication.data ?? [], total: communication.count ?? 0 } : null,
    openInvoices: openInvoices?.data ?? [],
    contracts: contracts ? { items: (contracts.data ?? []) as unknown as Row[], total: contracts.count ?? 0 } : null,
    invoices: invoices ? { items: (invoices.data ?? []) as unknown as Row[], total: invoices.count ?? 0 } : null,
    maintenance: maintenance ? { items: (maintenance.data ?? []) as unknown as Row[], total: maintenance.count ?? 0 } : null,
  };
}

export async function propertyChoices(organizationId: string) {
  const { data, error } = await readAllRelationRows<{ id: string; address: string; city: string; name: string }, { code: string }>((after) => {
    const page = createAdminClient().from("Property").select("id,address,city,name")
      .eq("organizationId", organizationId).order("id").limit(RELATION_PAGE_SIZE);
    return after ? page.gt("id", after) : page;
  });
  if (error || !data) throw new Error("Kunde inte läsa fastigheter.");
  return data.sort((a,b) => a.address.localeCompare(b.address, "sv"));
}

export async function listAdminPersons(
  organizationId: string, search: string | undefined, offset: number, limit: number, protectedOnly = false, property?: string,
) {
  if (protectedOnly) {
    const actor = await getCurrentUser();
    if (!actor || actor.organizationId !== organizationId || !actor.roleSlugs.includes("superadmin")
      || propertyScopeForPermission(actor, "persons", "read") !== null) {
      return { persons: [] as Row[], total: 0 };
    }
    await audit({
      organizationId, userId: actor.id, action: "protected_person_list", entityType: "person",
    });
  }
  const admin = createAdminClient();
  let query = admin
    .from(property ? "admin_property_contacts" : protectedOnly ? "admin_protected_person_catalog" : search ? "Person" : "api_customer_catalog")
    .select(property ? "id,firstName,lastName,email,phone,protectedIdentity,createdAt,source" : "id,firstName,lastName,email,phone,protectedIdentity,createdAt", { count: "exact" })
    .eq("organizationId", organizationId)
    .eq("protectedIdentity", protectedOnly);
  if (property) query = property === "utan" ? query.is("propertyId", null) : query.eq("propertyId", property);
  if (search) query = query.ilike(protectedOnly ? "searchText" : "customer_search", `%${escapeAdminSearch(search)}%`);
  const { data, error, count } = await query
    .order("lastName", { ascending: true })
    .order("firstName", { ascending: true })
    .order("id", { ascending: true })
    .range(offset, offset + limit - 1);
  if (error) fail("Personadministration", error);
  const persons = (data ?? []) as unknown as Row[];
  const personIds = persons.map((row) => String(row.id));
  if (personIds.length === 0) return { persons, total: count ?? 0 };
  const [roleResult, userResult, invitationResult, referenceResult, partyResult] = await Promise.all([
    readAllRelationRows((afterId) => {
      const page = admin.from("PersonRole").select("id,personId,role").in("personId", personIds)
        .order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? page : page.gt("id", afterId);
    }),
    readAllRelationRows((afterId) => {
      const page = admin.from("User").select("id,personId,lastLoginAt,isActive,email,emailVerifiedAt")
        .eq("organizationId", organizationId).in("personId", personIds).order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? page : page.gt("id", afterId);
    }),
    readAllRelationRows((afterId) => {
      const page = admin.from("Invitation").select("id,personId,expiresAt,acceptedAt,revokedAt,lockedAt,createdAt").eq("organizationId", organizationId).in("personId", personIds)
        .order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? page : page.gt("id", afterId);
    }),
    readAllRelationRows((afterId) => {
      const page = admin.from("ExternalReference").select("id,personId,externalSystem,externalId").eq("organizationId", organizationId).eq("entityType", "customer").in("personId", personIds)
        .order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? page : page.gt("id", afterId);
    }),
    readAllRelationRows((afterId) => {
      const page = admin.from("ContractParty")
        .select("id,personId,contractId,role,contract:Contract!ContractParty_contractId_fkey!inner(id,unitId,unit:Unit!Contract_unitId_fkey(id,address))")
        .in("personId", personIds).in("role", ["TENANT", "CO_TENANT"])
        .eq("contract.organizationId", organizationId).eq("contract.status", "ACTIVE")
        .eq("contract.current_tenancy", true)
        .eq("contract.unit.organizationId", organizationId).order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? page : page.gt("id", afterId);
    }),
  ]);
  if (roleResult.error) fail("Personroller", roleResult.error);
  if (userResult.error) fail("Personkonton", userResult.error);
  if (invitationResult.error) fail("Personinbjudningar", invitationResult.error);
  if (referenceResult.error) fail("Personreferenser", referenceResult.error);
  if (partyResult.error) fail("Personavtalsparter", partyResult.error);
  const invitations = (invitationResult.data ?? [])
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))
    .map((row) => ({
      ...row,
      expiresAt: new Date(row.expiresAt),
      acceptedAt: row.acceptedAt ? new Date(row.acceptedAt) : null,
    }));
  const roles = groupBy((roleResult.data ?? []) as unknown as Row[], "personId");
  const invitationGroups = groupBy(invitations, "personId");
  const references = groupBy((referenceResult.data ?? []) as unknown as Row[], "personId");
  const partyGroups = groupBy((partyResult.data ?? []) as unknown as Row[], "personId");
  const userRows = (userResult.data ?? []) as unknown as Row[];
  const userIds = userRows.map((row) => String(row.id));
  const { data: userRoleData, error: userRoleError } = userIds.length
    ? await readAllRelationRows((afterId) => {
        const page = admin.from("UserRole").select("id,userId,roleId")
          .in("userId", userIds).order("id").limit(RELATION_PAGE_SIZE);
        return afterId === null ? page : page.gt("id", afterId);
      })
    : { data: [], error: null };
  if (userRoleError) fail("Personernas personalroller", userRoleError);
  const userRoleRows = (userRoleData ?? []) as unknown as Row[];
  const staffRoleIds = [...new Set(userRoleRows.map((row) => row.roleId).filter(Boolean))];
  const scopedStaffRoles: Row[] = [];
  for (let index = 0; index < staffRoleIds.length; index += 100) {
    const ids = staffRoleIds.slice(index, index + 100);
    const { data: staffRoleData, error: staffRoleError } = await readAllRelationRows((afterId) => {
      const page = admin.from("Role").select("id,organizationId,name,slug")
        .in("id", ids).order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? page : page.gt("id", afterId);
    });
    if (staffRoleError) fail("Personernas rollnamn", staffRoleError);
    scopedStaffRoles.push(...((staffRoleData ?? []) as unknown as Row[]).filter(
      (row) => row.organizationId === null || String(row.organizationId) === organizationId,
    ));
  }
  const staffRoleMap = new Map<string, Row>(
    scopedStaffRoles.map((row) => [String(row.id), row] as const)
  );
  const hydratedUserRoles = userRoleRows.map((row) => ({
    ...row,
    role: staffRoleMap.get(String(row.roleId)) ?? null,
  })) as Row[];
  const staffRolesByUser = groupBy(hydratedUserRoles, "userId");
  const users = new Map<string, Row>(
    userRows.map((row) => [
      String(row.personId),
      { ...row, staffRoles: staffRolesByUser.get(String(row.id)) ?? [] },
    ] as const)
  );
  return { persons: persons.map((person) => ({
    ...person,
    roles: roles.get(String(person.id)) ?? [],
    user: users.get(String(person.id)) ?? null,
    contractParties: partyGroups.get(String(person.id)) ?? [],
    invitations: (invitationGroups.get(String(person.id)) ?? []).slice(0, 1),
    externalReferences: references.get(String(person.id)) ?? [],
  })) as Row[], total: count ?? 0 };
}

async function countAdminRows(
  table: string,
  organizationId: string,
  configure?: (query: any) => any,
  projection = "id"
): Promise<number> {
  const admin = createAdminClient();
  let query: any = admin
    .from(table)
    .select(projection, { count: "exact", head: true })
    .eq("organizationId", organizationId);
  if (configure) query = configure(query);
  const { count, error } = await query;
  if (error) fail(`Dashboardmått: ${table}`, error);
  return count ?? 0;
}

async function countUnitsOpenForApplication(organizationId: string) {
  const supabase = await createServerSupabaseClient();
  const { count, error } = await supabase.from(unitsOpenForApplication)
    .select("id", { count: "exact", head: true }).eq("organizationId", organizationId);
  if (error) fail("Objekt öppna för ansökan", error);
  return count ?? 0;
}

async function getAdminDashboardMetricsFallback(
  organizationId: string,
  actor: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>,
  now: Date
): Promise<Record<string, number>> {
  const { today, endDate } = dashboardMoveWindow(now);
  const count = (resource: Parameters<typeof hasPermission>[1], table: string, configure?: Parameters<typeof countAdminRows>[2]) =>
    hasPermission(actor.permissions, resource, "read") ? countAdminRows(table, organizationId, configure) : Promise.resolve(0);

  const countMoveIns = (status: string) => hasPermission(actor.permissions, "contracts", "read")
    ? countAdminRows("Contract", organizationId,
      query => filterMoveInWorklist(query, status, organizationId, now), "id," + moveInRelation)
    : Promise.resolve(0);

  const [
    totalUnits,
    rentedUnits,
    upcomingUnits,
    forSaleUnits,
    publishedListings,
    activeApplications,
    contractsAwaitingSignature,
    overdueInvoices,
    activeMaintenanceRequests,
    urgentWorkOrders,
    upcomingMoveIns,
    startedMoveIns,
    missedMoveIns,
    unbookedMoveIns,
    upcomingMoveOuts,
    failedWebhooks,
    pendingReviewItems,
    failedSyncJobs,
  ] = await Promise.all([
    count("units", "Unit"),
    count("units", "Unit", (query) => query.eq("status", "RENTED")),
    count("units", "Unit", (query) => query.eq("status", "UPCOMING")),
    count("units", "Unit", (query) => query.in("status", ["FOR_SALE", "BIDDING"])),
    count("listings", "Listing", (query) => query.eq("status", "PUBLISHED")),
    count("applications", "Application", (query) => query.in("status", ongoingApplicationStatuses)),
    count("contracts", "Contract", (query) => query.in("status", ["SENT_FOR_SIGNING", "PARTIALLY_SIGNED"])),
    count("invoices", overdueInvoiceView),
    count("maintenance", "MaintenanceRequest", (query) => query.not("status", "in", "(CLOSED,REJECTED)")),
    count("workorders", "WorkOrder", (query) => query
      .eq("priority", "URGENT")
      .not("status", "in", "(DONE,APPROVED,INVOICED,CANCELLED)")),
    countMoveIns("move_in_30_days"),
    countMoveIns("move_in_overdue"),
    countMoveIns("move_in_time_passed"),
    countMoveIns("move_in_unbooked"),
    count("terminations", "Termination", (query) => query
      .gte("effectiveEndDate", today)
      .lte("effectiveEndDate", endDate)
      .neq("status", "CANCELLED")),
    count("webhooks", "WebhookDelivery", (query) => query.in("status", ["FAILED", "DEAD_LETTER"])),
    count("integrations", "SyncReviewItem", (query) => query.eq("status", "PENDING")),
    count("integrations", "IntegrationSyncJob", (query) => query.eq("status", "FAILED")),
  ]);

  return {
    totalUnits,
    rentedUnits,
    upcomingUnits,
    forSaleUnits,
    publishedListings,
    activeApplications,
    contractsAwaitingSignature,
    overdueInvoices,
    activeMaintenanceRequests,
    urgentWorkOrders,
    upcomingMoveIns,
    startedMoveIns,
    missedMoveIns,
    unbookedMoveIns,
    upcomingMoveOuts,
    failedWebhooks,
    pendingReviewItems,
    failedSyncJobs,
  };
}

const overviewMetrics = {
  units: ["totalUnits", "rentedUnits", "upcomingUnits", "forSaleUnits"],
  listings: ["publishedListings"],
  applications: ["activeApplications"],
  contracts: ["contractsAwaitingSignature", "upcomingMoveIns", "startedMoveIns", "missedMoveIns", "unbookedMoveIns"],
  invoices: ["overdueInvoices"],
  maintenance: ["activeMaintenanceRequests"],
  workorders: ["urgentWorkOrders"],
  terminations: ["upcomingMoveOuts"],
  webhooks: ["failedWebhooks"],
  integrations: ["pendingReviewItems", "failedSyncJobs"],
} as const;

async function readOverviewCounts(
  organizationId: string,
  actor: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>,
  now: Date,
) {
  const { data, error } = await createAdminClient().rpc("admin_overview_counts", {
    p_organization_id: organizationId,
    p_actor_user_id: actor.id,
    p_now: now.toISOString(),
  });
  // Only a missing function during a rolling deploy can use the legacy path.
  // Never retry permission errors, timeouts or failed queries as 18 HEADs.
  if (error?.code === "PGRST202") return getAdminDashboardMetricsFallback(organizationId, actor, now);
  if (error || !data || typeof data !== "object" || Array.isArray(data)) fail("Dashboardmått", error);
  return data as Record<string, number>;
}

export async function getAdminDashboardMetrics(organizationId: string): Promise<Record<string, number>> {
  const actor = await getCurrentUser();
  if (!actor || actor.organizationId !== organizationId) throw new Error("Du saknar åtkomst till organisationen.");
  const metrics: Record<string, number> = { paidAmount: 0 };
  const allowed: string[] = [];
  for (const resource of Object.keys(overviewMetrics) as (keyof typeof overviewMetrics)[]) {
    const keys = overviewMetrics[resource];
    for (const key of keys) metrics[key] = 0;
    if (hasPermission(actor.permissions, resource, "read")) allowed.push(...keys);
  }
  const [counts, availableUnits] = await Promise.all([
    allowed.length ? readOverviewCounts(organizationId, actor, new Date()) : null,
    hasPermission(actor.permissions, "units", "read") ? countUnitsOpenForApplication(organizationId) : 0,
  ]);
  if (counts) {
    for (const key of allowed) {
      if (!Number.isSafeInteger(counts[key]) || counts[key] < 0) fail("Dashboardmått", null);
      metrics[key] = counts[key];
    }
  }
  return { ...metrics, availableUnits };
}

/** Property overview counts are separately permission-gated and must not reuse organization totals. */
export async function getAdminDashboardPropertyOverview(organizationId: string, propertyId?: string) {
  const user = await getCurrentUser();
  if (!user || user.organizationId !== organizationId || propertyScopeForPermission(user, "properties", "read") !== null) return null;
  const choices = await listUnitPropertyChoices(organizationId, true);
  if (choices.error) fail("Fastighetsval", choices.error);
  const properties = choices.data.map(p => ({ id: String(p.id), name: String(p.name) }));
  const selected = properties.find(p => p.id === propertyId);
  if (!selected) return { properties, selected: null, metrics: null };
  const canUnits = propertyScopeForPermission(user, "units", "read") === null;
  const canListings = propertyScopeIncludes(propertyScopeForPermission(user, "listings", "read"), selected.id);
  const canMaintenance = propertyScopeForPermission(user, "maintenance", "read") === null;
  const admin = createAdminClient();
  const [units, rented, published, maintenance] = await Promise.all([
    canUnits ? countAdminRows("Unit", organizationId, query => query.eq("propertyId", selected.id)) : null,
    canUnits ? countAdminRows("Unit", organizationId, query => query.eq("propertyId", selected.id).eq("status", "RENTED")) : null,
    canListings ? admin.from("Listing").select("id,scopeUnit:Unit!Listing_unitId_fkey!inner(propertyId)", { count: "exact", head: true }).eq("organizationId", organizationId).eq("scopeUnit.propertyId", selected.id).eq("status", "PUBLISHED") : null,
    canMaintenance ? countAdminRows("MaintenanceRequest", organizationId, query => query.eq("propertyId", selected.id).not("status", "in", "(CLOSED,REJECTED)")) : null,
  ]);
  if (published?.error) fail("Fastighetens annonser", published.error);
  return { properties, selected, metrics: { units, rented, published: published ? published.count ?? 0 : null, maintenance } };
}

export async function getAdminReportMetrics(organizationId: string) {
  const { data, error } = await createAdminClient().rpc("admin_report_metrics", {
    p_organization_id: organizationId,
    p_now: new Date().toISOString(),
  });
  if (error) fail("Rapportmått", error);
  return data as Record<string, any>;
}

export async function getAdminInvoiceCurrencyMetrics(organizationId: string) {
  const { data, error } = await createAdminClient()
    .from("admin_invoice_currency_metrics")
    .select("currency,invoiceCount,totalAmount,paidAmount,overdueCount,overdueBalance")
    .eq("organizationId", organizationId)
    .order("currency");
  if (error) fail("Ekonomiska rapportmått", error);
  return (data ?? []).map((row) => ({
    currency: String(row.currency),
    invoiceCount: Number(row.invoiceCount),
    totalAmount: Number(row.totalAmount),
    paidAmount: Number(row.paidAmount),
    overdueCount: Number(row.overdueCount),
    overdueBalance: Number(row.overdueBalance),
  }));
}

export async function listAdminWebhooks(organizationId: string, pages={subscriptions:1,deliveries:1,inbound:1}, failedOnly = false, requestedPageSize = 50) {
  const pageSize = parsePageSize(requestedPageSize);
  const admin = createAdminClient();
  const range = (page:number) => [(page-1)*pageSize,page*pageSize-1] as const;
  let deliveryQuery = admin.from("WebhookDelivery")
    .select("id,subscriptionId,eventType,status,attempts,lastAttemptAt,lastStatusCode,lastError,deliveredAt,createdAt,subscription:WebhookSubscription!WebhookDelivery_subscriptionId_fkey(id,url,isActive,organizationId)",{count:"exact"})
    .eq("organizationId",organizationId).eq("subscription.organizationId",organizationId);
  if (failedOnly) deliveryQuery = deliveryQuery.in("status", ["FAILED", "DEAD_LETTER"]);
  const [subscriptionResult, deliveryResult, inboundResult] = await Promise.all([
    admin.from("WebhookSubscription")
      .select("id,url,events,isActive,disabledAt,disabledReason,retiredAt,createdAt,deliveryCount:WebhookDelivery!WebhookDelivery_subscriptionId_fkey(count)",{count:"exact"})
      .eq("organizationId",organizationId).eq("deliveryCount.organizationId",organizationId)
      .order("createdAt",{ascending:false}).order("id").range(...range(pages.subscriptions)),
    deliveryQuery
      .order("createdAt",{ascending:false}).order("id").range(...range(pages.deliveries)),
    admin.from("InboundWebhookEvent")
      .select("id,provider,eventId,eventType,signatureValid,processedAt,processingError,createdAt",{count:"exact"})
      .eq("organizationId",organizationId)
      .order("createdAt",{ascending:false}).order("id").range(...range(pages.inbound)),
  ]);
  if(subscriptionResult.error && subscriptionResult.error.code !== "PGRST103") fail("Webhook-prenumerationer",subscriptionResult.error);
  if(deliveryResult.error && deliveryResult.error.code !== "PGRST103") fail("Webhook-leveranser",deliveryResult.error);
  if(inboundResult.error && inboundResult.error.code !== "PGRST103") fail("Inkommande webhooks",inboundResult.error);
  const subscriptions=((subscriptionResult.data??[]) as unknown as Row[]).map(({deliveryCount,...row})=>({...row,_count:{deliveries:Number(deliveryCount?.[0]?.count??0)}}));
  return {
    subscriptions:subscriptions as Row[],
    deliveries:((deliveryResult.data??[]) as unknown as Row[]).map(row=>({...row,subscription:row.subscription?.organizationId===organizationId?row.subscription:null})) as Row[],
    inboundEvents:(inboundResult.data??[]) as unknown as Row[],
    totals:{subscriptions:subscriptionResult.count??0,deliveries:deliveryResult.count??0,inbound:inboundResult.count??0}
  };
}

export async function listAdminIntegrations(organizationId: string, pages: { connections: number; jobs: number; reviews: number; persons?: number } = { connections: 1, jobs: 1, reviews: 1 }, personSearch = "", failedOnly = false, requestedPageSize = 50) {
  const pageSize = parsePageSize(requestedPageSize);
  const admin = createAdminClient();
  const range = (page: number) => [(page-1)*pageSize, page*pageSize-1] as const;
  let personQuery = admin.from("Person").select("id,firstName,lastName,email", {count:"exact"}).eq("organizationId", organizationId).eq("protectedIdentity",false);
  if (personSearch) personQuery = personQuery.ilike("customer_search", `%${escapeAdminSearch(personSearch)}%`);
  let jobQuery = admin.from("IntegrationSyncJob")
    .select("id,connectionId,jobType,status,startedAt,finishedAt,itemsProcessed,itemsCreated,itemsUpdated,itemsSkipped,itemsFailed,error,createdAt,managed,itemsTotal,nextAttemptAt,log,connection:IntegrationConnection!IntegrationSyncJob_connectionId_fkey(name,organizationId)",{count:"exact"})
    .eq("organizationId", organizationId);
  if (failedOnly) jobQuery = jobQuery.eq("status", "FAILED");
  const [connectionResult, jobResult, reviewResult, personResult] = await Promise.all([
    admin
      .from("IntegrationConnection")
      .select("id,provider,name,isActive,settings,lastSyncAt,createdAt,updatedAt",{count:"exact"})
      .eq("organizationId", organizationId)
      .order("createdAt", { ascending: false })
      .order("id").range(...range(pages.connections)),
    jobQuery
      .order("createdAt", { ascending: false })
      .order("id").range(...range(pages.jobs)),
    admin
      .from("SyncReviewItem")
      .select("id,syncJobId,entityType,externalSystem,externalId,payload,reason,status,createdAt,updatedAt",{count:"exact"})
      .eq("organizationId", organizationId)
      .eq("status", "PENDING")
      .order("createdAt", { ascending: true })
      .order("id").range(...range(pages.reviews)),
    personQuery.order("lastName").order("firstName").order("id").range(...range(pages.persons ?? 1)),
  ]);
  if (connectionResult.error && connectionResult.error.code !== "PGRST103") fail("Integrationsanslutningar", connectionResult.error);
  if (jobResult.error && jobResult.error.code !== "PGRST103") fail("Integrationsjobb", jobResult.error);
  if (reviewResult.error && reviewResult.error.code !== "PGRST103") fail("Integrationsgranskning", reviewResult.error);
  if (personResult.error && personResult.error.code !== "PGRST103") fail("Integrationspersoner", personResult.error);
  const connections = (connectionResult.data ?? []) as unknown as Row[];
  return {
    connections,
    syncJobs: ((jobResult.data ?? []) as unknown as Row[]).map((row) => ({
      ...row,
      connection: row.connection?.organizationId === organizationId ? row.connection : null,
    })) as Row[],
    reviewItems: (reviewResult.data ?? []) as unknown as Row[],
    persons: personResult.data ?? [],
    totals: { connections: connectionResult.count ?? 0, jobs: jobResult.count ?? 0, reviews: reviewResult.count ?? 0, persons: personResult.count ?? 0 },
  };
}

export async function updateStaffAccess(input: {
  organizationId: string;
  actorUserId: string;
  userId: string;
  operation: "deactivate" | "reassign";
  roleId?: string | null;
}) {
  const { error } = await createAdminClient().rpc("update_staff_access", {
    p_organization_id: input.organizationId,
    p_actor_user_id: input.actorUserId,
    p_user_id: input.userId,
    p_operation: input.operation,
    p_role_id: input.roleId ?? null,
  });
  if (!error) return;
  switch (error.message) {
    case "last_active_superadmin":
      throw new Error("Det måste finnas minst en aktiv superadmin.");
    case "staff_account_not_found":
    case "staff_account_deactivated":
      throw new Error("Personalkontot är avstängt eller kunde inte hittas.");
    case "staff_role_not_found":
      throw new Error("Rollen kan inte tilldelas.");
    default:
      fail("Ändra personalåtkomst", error);
  }
}

export async function listAdminUsersAndRoles(organizationId: string, options: { page?: number; pageSize?: number; search?: string; userId?: string; active?: "active" | "inactive" | "all" } = {}) {
  const pageSize = parsePageSize(options.pageSize);
  const admin = createAdminClient();
  const page = options.page && Number.isSafeInteger(options.page) && options.page > 0 && options.page * pageSize <= 2_147_483_647 ? options.page : 1;
  let usersQuery = admin.from("User")
    .select("id,personId,supplierId,email,emailVerifiedAt,lastLoginAt,isActive,staffDeactivatedAt,createdAt,searchPerson:Person!User_personId_fkey(id)", { count: "exact" })
    .eq("organizationId", organizationId);
  if (options.userId) usersQuery = usersQuery.eq("id", options.userId);
  if (options.active === "active" || options.active === "inactive") usersQuery = usersQuery.eq("isActive", options.active === "active");
  if (options.search) {
    usersQuery = usersQuery.ilike("email", `%${escapeAdminSearch(options.search.slice(0, 120))}%`)
      .eq("searchPerson.organizationId", organizationId)
      .eq("searchPerson.protectedIdentity", false)
      .or("personId.is.null,searchPerson.not.is.null");
  }
  const [userResult, localRoleResult, systemRoleResult] = await Promise.all([
    usersQuery.order("createdAt", { ascending: false }).order("id").range((page - 1) * pageSize, page * pageSize - 1),
    readAllRelationRows(afterId => {
      const query = admin.from("Role").select("id,organizationId,name,slug,description,isSystem,createdAt")
        .eq("organizationId", organizationId).order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? query : query.gt("id", afterId);
    }),
    readAllRelationRows(afterId => {
      const query = admin.from("Role").select("id,organizationId,name,slug,description,isSystem,createdAt")
        .is("organizationId", null).order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? query : query.gt("id", afterId);
    }),
  ]);
  if (userResult.error && userResult.error.code !== "PGRST103") fail("Adminanvändare", userResult.error);
  let userTotal = userResult.count ?? 0;
  if (userResult.error?.code === "PGRST103") {
    const recount = await usersQuery.range(0, 0);
    if (recount.error && recount.error.code !== "PGRST103") fail("Antal adminanvändare", recount.error);
    userTotal = recount.count ?? 0;
  }
  if (localRoleResult.error) fail("Lokala roller", localRoleResult.error);
  if (systemRoleResult.error) fail("Systemroller", systemRoleResult.error);
  const users = (userResult.data ?? []) as unknown as Row[];
  const roles = [
    ...((systemRoleResult.data ?? []) as unknown as Row[]),
    ...((localRoleResult.data ?? []) as unknown as Row[]),
  ].sort((a, b) => String(a.name).localeCompare(String(b.name), "sv"));
  const userIds = users.map((row) => String(row.id));
  const personIds = [...new Set(users.map((row) => row.personId).filter(Boolean))];
  const supplierIds = [...new Set(users.map((row) => row.supplierId).filter(Boolean))];
  const roleIds = roles.map((row) => String(row.id));
  const [personResult, personRoleResult, supplierResult, userRoleResult, permissionResult] = await Promise.all([
    personIds.length
      ? admin.from("Person").select("id,firstName,lastName,protectedIdentity").eq("organizationId", organizationId).in("id", personIds)
      : Promise.resolve({ data: [], error: null }),
    personIds.length
      ? readAllRelationRows((afterId) => {
          const page = admin.from("PersonRole").select("id,personId,role").in("personId", personIds)
            .order("id").limit(RELATION_PAGE_SIZE);
          return afterId === null ? page : page.gt("id", afterId);
        })
      : Promise.resolve({ data: [], error: null }),
    supplierIds.length
      ? admin.from("Supplier").select("id,name").eq("organizationId", organizationId).in("id", supplierIds)
      : Promise.resolve({ data: [], error: null }),
    userIds.length
      ? readAllRelationRows((afterId) => {
          const page = admin.from("UserRole").select("id,userId,roleId,propertyId").in("userId", userIds)
            .order("id").limit(RELATION_PAGE_SIZE);
          return afterId === null ? page : page.gt("id", afterId);
        })
      : Promise.resolve({ data: [], error: null }),
    roleIds.length
      ? readAllRelationRows((afterId) => {
          const page = admin.from("RolePermission").select("id,roleId,permission").in("roleId", roleIds)
            .order("id").limit(RELATION_PAGE_SIZE);
          return afterId === null ? page : page.gt("id", afterId);
        })
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (personResult.error) fail("Adminanvändarnas personer", personResult.error);
  if (personRoleResult.error) fail("Adminanvändarnas personroller", personRoleResult.error);
  if (supplierResult.error) fail("Adminanvändarnas entreprenörer", supplierResult.error);
  if (userRoleResult.error) fail("Användarroller", userRoleResult.error);
  if (permissionResult.error) fail("Rollbehörigheter", permissionResult.error);
  const personRoles = groupBy((personRoleResult.data ?? []) as unknown as Row[], "personId");
  const persons = new Map<string, Row>(
    ((personResult.data ?? []) as unknown as Row[]).map((row) => [
      String(row.id),
      { ...publicRelatedPerson(row), roles: personRoles.get(String(row.id)) ?? [] },
    ] as const)
  );
  const suppliers = new Map<string, Row>(
    ((supplierResult.data ?? []) as unknown as Row[]).map((row) => [String(row.id), row] as const)
  );
  const roleMap = new Map<string, Row>(roles.map((row) => [String(row.id), row] as const));
  const hydratedUserRoles = ((userRoleResult.data ?? []) as unknown as Row[]).map((row) => ({
    ...row,
    role: roleMap.get(String(row.roleId)) ?? null,
  })) as Row[];
  const userRoles = groupBy(hydratedUserRoles, "userId");
  const roleUsers = groupBy((userRoleResult.data ?? []) as unknown as Row[], "roleId");
  const permissions = groupBy((permissionResult.data ?? []) as unknown as Row[], "roleId");
  return {
    total: userTotal,
    users: users.map((row) => ({
      ...row,
      person: persons.get(String(row.personId)) ?? null,
      email: row.personId && (!persons.has(String(row.personId)) || persons.get(String(row.personId))?.protectedIdentity) ? "Skyddad uppgift" : row.email,
      supplier: suppliers.get(String(row.supplierId)) ?? null,
      userRoles: userRoles.get(String(row.id)) ?? [],
    })) as Row[],
    roles: roles.map((row) => ({
      ...row,
      permissions: permissions.get(String(row.id)) ?? [],
      _count: { userRoles: roleUsers.get(String(row.id))?.length ?? 0 },
    })) as Row[],
  };
}

async function listUnitPropertyChoices(organizationId: string, namesOnly = false) {
  const admin = createAdminClient();
  const rows: Row[] = [];
  let cursor: string | undefined;
  for (;;) {
    // A short page may be a PostgREST cap. An exact first-page count lets
    // small portfolios finish in one read without truncating capped results.
    let query = admin.from("Property")
      .select(namesOnly ? "id,name" : "id,name,address,postalCode,city", cursor ? {} : { count: "exact" })
      .eq("organizationId", organizationId).order("id").limit(500);
    if (cursor) query = query.gt("id", cursor);
    const { data, error, count } = await query;
    if (error) return { data: [], error };
    const batch = (data ?? []) as unknown as Row[];
    rows.push(...batch);
    if (!batch.length || (!cursor && count === batch.length)) break;
    cursor = String(batch[batch.length - 1].id);
  }
  return { data: rows.sort((a, b) => String(a.name).localeCompare(String(b.name), "sv-SE")), error: null };
}
