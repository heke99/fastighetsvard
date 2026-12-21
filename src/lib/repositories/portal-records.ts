import "server-only";
import type { PostgrestError } from "@supabase/supabase-js";
import { sha256 } from "@/lib/crypto";
import { normalizeSavedSearch, savedSearchReceiptId } from "@/lib/saved-search";
import { utcTimestampForClient } from "@/lib/utc-timestamp";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { invoiceDateRange, type PortalInvoiceFilters } from "@/lib/portal-invoice-filters";
import { readAllRelationRows, RELATION_PAGE_SIZE } from "@/lib/repositories/relation-pagination";

function fail(operation: string, error: PostgrestError): never {
  throw new Error(`${operation} misslyckades (${error.code}).`);
}

export async function getMyProfile(personId: string) {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("Person")
    .select("id,organizationId,firstName,lastName,email,phone,address,postalCode,city,optionalNotificationsEnabled")
    .eq("id", personId)
    .maybeSingle();
  if (error) fail("Profilsökning", error);
  return data;
}

export async function updateMyProfile(
  personId: string,
  expected: Record<string, string>,
  changes: Record<string, string>
): Promise<{ conflict: boolean; changed: string[]; profile: Record<string, string> }> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("update_my_contact_profile", {
    p_person_id: personId, p_expected: expected, p_changes: changes,
  });
  if (error || !data?.profile) throw new Error("Profiluppdateringen kunde inte bekräftas.");
  return data;
}

export async function listMySavedSearches(personId: string) {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("SavedSearch")
    .select("id,name,criteria,emailAlerts,smsAlerts,lastNotifiedAt,createdAt")
    .eq("personId", personId)
    .order("createdAt", { ascending: false })
    .limit(100);
  if (error) fail("Bevakningar", error);
  return data ?? [];
}

export async function listMySavedSearchPage(personId: string, page: number) {
  const client = await createServerSupabaseClient();
  const safePage = Number.isSafeInteger(page) && page > 0 && page <= 100_000 ? page : 1;
  function query(head = false) {
    return client.from("SavedSearch").select("id,name,criteria,emailAlerts,smsAlerts,lastNotifiedAt,createdAt,updatedAt", { count: "exact", head }).eq("personId", personId);
  }
  const { data, error, count } = await query().order("createdAt", { ascending: false }).order("id")
    .range((safePage - 1) * 50, safePage * 50 - 1);
  if (error && error.code !== "PGRST103") fail("Sparade sökningar", error);
  let total = count;
  if (error?.code === "PGRST103" && total == null) {
    const counted = await query(true);
    if (counted.error) fail("Antal sparade sökningar", counted.error);
    total = counted.count;
  }
  return { items: data ?? [], total: total ?? 0 };
}

export async function getMySavedSearch(personId: string, id: string) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.from("SavedSearch").select("id,name,criteria,emailAlerts,updatedAt")
    .eq("personId", personId).eq("id", id).maybeSingle();
  if (error) fail("Sparad sökning", error);
  return data;
}

export async function updateMySavedSearch(input: { organizationId: string; personId: string; id: string; name: string; criteria: Record<string, string>; expectedUpdatedAt: string }) {
  const client = await createServerSupabaseClient();
  const criteria = normalizeSavedSearch(input.criteria);
  const nextId = sha256(JSON.stringify([input.organizationId, input.personId, criteria]));
  const { data, error } = await client.rpc("update_my_saved_search", {
    p_id: input.id, p_next_id: nextId, p_name: input.name, p_criteria: criteria, p_expected_updated_at: input.expectedUpdatedAt,
  });
  if (error) {
    const conflict = error.code === "PT409" || error.code === "23505";
    const missing = error.code === "P0002";
    return { error: conflict ? (error.message.includes("already_exists") ? "En sökning med dessa filter finns redan sparad. Öppna den från listan." : "Sökningen har ändrats. Ladda om listan innan du sparar igen.") : missing ? "Sökningen finns inte längre." : "Sökningen kunde inte sparas. Försök igen.", status: conflict ? 409 : missing ? 404 : 500 };
  }
  const receipt = data as { id?: unknown; updatedAt?: unknown } | null;
  if (savedSearchReceiptId(receipt) !== nextId || typeof receipt?.updatedAt !== "string" || !utcTimestampForClient(receipt.updatedAt)) {
    return { error: "Sparandet kunde inte bekräftas. Kontrollera listan innan du försöker igen.", status: 503 };
  }
  return { data: { id: nextId, updatedAt: receipt.updatedAt } };
}

const INVOICE_COLUMNS = [
  "id", "invoiceNumber", "status", "invoiceDate", "dueDate", "periodStart",
  "periodEnd", "currency", "totalAmount", "vatAmount", "paidAmount",
  "isCreditNote", "creditsInvoiceId", "ocr", "bankgiro", "reference",
  "pdfUrl", "contractId", "createdAt", "updatedAt",
].join(",");

export const UNPAID_INVOICE_STATUSES = ["SENT", "PARTIALLY_PAID", "OVERDUE", "REMINDED", "COLLECTION"];

export async function listMyInvoices(personId: string, limit = 50, options?: { unpaidOnly: boolean }) {
  const supabase = await createServerSupabaseClient();
  let query = supabase.from("Invoice").select(INVOICE_COLUMNS).eq("personId", personId);
  if (options?.unpaidOnly) query = query.in("status", UNPAID_INVOICE_STATUSES).eq("hasOpenDebit", true);
  const { data, error } = await query
    .order(options?.unpaidOnly ? "dueDate" : "invoiceDate", { ascending: Boolean(options?.unpaidOnly) })
    .order("id", { ascending: true })
    .limit(Math.min(100, Math.max(1, limit)));
  if (error) fail("Fakturor", error);
  return (data ?? []) as unknown as Record<string, any>[];
}

/** Full history is navigable independently of current tenancy and dashboard previews. */
export async function listMyInvoiceHistoryPage(personId: string, page: number, filters?: PortalInvoiceFilters) {
  const supabase = await createServerSupabaseClient();
  const safePage = Number.isSafeInteger(page) && page > 0 && page <= 100_000 ? page : 1;
  const offset = (safePage - 1) * 50;
  function query(head = false) {
    let scoped = supabase.from("Invoice").select(INVOICE_COLUMNS, { count: "exact", head }).eq("personId", personId);
    if (filters?.status === "unpaid") scoped = scoped.in("status", UNPAID_INVOICE_STATUSES).eq("hasOpenDebit", true);
    if (filters?.status === "paid") scoped = scoped.eq("status", "PAID");
    const dates = filters && invoiceDateRange(filters);
    if (dates) scoped = scoped.gte("invoiceDate", dates.from).lt("invoiceDate", dates.until);
    return scoped;
  }
  const { data, error, count } = await query()
    .order("invoiceDate", { ascending: false })
    .order("id", { ascending: true })
    .range(offset, offset + 49);
  if (error && error.code !== "PGRST103") fail("Fakturahistorik", error);
  let total = count;
  if (error?.code === "PGRST103" && total == null) {
    const fallback = await query(true);
    if (fallback.error) fail("Fakturahistorikens antal", fallback.error);
    total = fallback.count;
  }
  return { items: (data ?? []) as unknown as Record<string, any>[], total: total ?? 0 };
}

export async function listMyActiveMaintenancePreview(personId: string) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.from("MaintenanceRequest").select("id,requestNumber,title,status,updatedAt")
    .eq("personId", personId).not("status", "in", "(CLOSED,REJECTED)").order("updatedAt", { ascending: false }).order("id").limit(3);
  if (error) fail("Pågående felanmälningar", error);
  return data ?? [];
}

export async function listMyDocuments(): Promise<Record<string, any>[]> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("current_person_document_catalog");
  if (error) fail("Persondokument", error);
  return ((data ?? []) as { payload: Record<string, any> }[]).map((row) => row.payload);
}

export async function listMyMaintenanceRequests(personId: string): Promise<Record<string, any>[]> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("MaintenanceRequest")
    .select("id,organizationId,unitId,propertyId,requestNumber,title,category,status,isEmergency,createdAt")
    .eq("personId", personId)
    .order("createdAt", { ascending: false })
    .limit(100);
  if (error) fail("Felanmälningar", error);
  return attachMaintenanceLocations((data ?? []) as Record<string, any>[]);
}

export async function listMyMaintenanceHistoryPage(personId: string, page: number) {
  const supabase = await createServerSupabaseClient();
  const offset = (page - 1) * 50;
  const { data, error, count } = await supabase.from("MaintenanceRequest")
    .select("id,organizationId,unitId,propertyId,requestNumber,title,category,status,isEmergency,createdAt", { count: "exact" })
    .eq("personId", personId)
    .order("createdAt", { ascending: false })
    .order("id", { ascending: true })
    .range(offset, offset + 49);
  if (error && error.code !== "PGRST103") fail("Felanmälanshistorik", error);
  let total = count;
  if (error?.code === "PGRST103" && total == null) {
    const fallback = await supabase.from("MaintenanceRequest").select("id", { count: "exact", head: true }).eq("personId", personId);
    if (fallback.error) fail("Felanmälanshistorikens antal", fallback.error);
    total = fallback.count;
  }
  return { items: await attachMaintenanceLocations((data ?? []) as Record<string, any>[]), total: total ?? 0 };
}

async function attachMaintenanceLocations(rows: Record<string, any>[]): Promise<Record<string, any>[]> {
  if (!rows.length) return [];
  const admin=createAdminClient();
  const unitIds=[...new Set(rows.map(row=>row.unitId).filter(Boolean))];
  const propertyIds=[...new Set(rows.map(row=>row.propertyId).filter(Boolean))];
  const [units,properties]=await Promise.all([
    unitIds.length ? admin.from("Unit").select("id,organizationId,address,city").in("id",unitIds) : Promise.resolve({data:[],error:null}),
    propertyIds.length ? admin.from("Property").select("id,organizationId,address,city").in("id",propertyIds) : Promise.resolve({data:[],error:null}),
  ]);
  if(units.error) fail("Felanmälansobjekt",units.error); if(properties.error) fail("Felanmälansfastighet",properties.error);
  const unitMap = new Map<string, Record<string, any>>(((units.data ?? []) as unknown as Record<string, any>[]).map(row => [String(row.id), row] as const));
  const propertyMap = new Map<string, Record<string, any>>(((properties.data ?? []) as unknown as Record<string, any>[]).map(row => [String(row.id), row] as const));
  return rows.map(row=>({...row,unit:unitMap.get(row.unitId)?.organizationId===row.organizationId?unitMap.get(row.unitId):null,property:propertyMap.get(row.propertyId)?.organizationId===row.organizationId?propertyMap.get(row.propertyId):null}));
}

export async function listMyContracts(options?: {
  contractId?: string;
  statuses?: string[];
  roles?: string[];
}): Promise<Record<string, any>[]> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("current_person_contract_catalog", {
    p_contract_id: options?.contractId ?? null,
    p_statuses: options?.statuses ?? null,
    p_roles: options?.roles ?? null,
  });
  if (error) fail("Avtal", error);
  return (Array.isArray(data) ? data : [])
    .map((row) => row && typeof row === "object" && "payload" in row ? row.payload : null)
    .filter((row): row is Record<string, any> => Boolean(row) && typeof row === "object");
}

export async function getMyContract(contractId: string) {
  const rows = await listMyContracts({ contractId });
  return rows[0] ?? null;
}

export async function listMyRentalUnits(): Promise<Array<{
  id: string;
  propertyId: string;
  unitNumber: string;
    address: string;
  city: string;
  [key: string]: any;
}>> {
  const contracts = await listMyContracts({
    statuses: ["ACTIVE"],
    roles: ["TENANT", "CO_TENANT"],
  });
  return [...new Map(
    contracts
      .filter((contract) => contract.isCurrentTenancy)
      .map((contract) => contract.unit as Record<string, any> | undefined)
      .filter((unit): unit is Record<string, any> => Boolean(unit?.id))
      .map((unit) => [String(unit.id), unit] as const)
  ).values()] as Array<{
    id: string;
    propertyId: string;
    unitNumber: string;
    address: string;
    city: string;
    [key: string]: any;
  }>;
}

export async function getMyRentalUnit(unitId: string) {
  const units = await listMyRentalUnits();
  return units.find((unit) => unit.id === unitId) ?? null;
}

export async function getMyInvoice(
  personId: string,
  invoiceId: string
): Promise<Record<string, any> | null> {
  const supabase = await createServerSupabaseClient();
  const { data: invoice, error } = await supabase
    .from("Invoice")
    .select(INVOICE_COLUMNS)
    .eq("id", invoiceId)
    .eq("personId", personId)
    .maybeSingle();
  if (error) fail("Faktura", error);
  if (!invoice) return null;
  const invoiceRow = invoice as unknown as Record<string, any>;

  const [linesResult, allocationsResult, creditNotesResult, historyResult] = await Promise.all([
    readAllRelationRows((afterId) => {
      const page = supabase.from("InvoiceLine")
        .select("id,description,quantity,unitPrice,vatRate,amount,sortOrder")
        .eq("invoiceId", invoiceId).order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? page : page.gt("id", afterId);
    }),
    readAllRelationRows((afterId) => {
      const page = supabase.from("PaymentAllocation")
        .select("id,paymentId,amount,createdAt,correctedAt")
        .eq("invoiceId", invoiceId).order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? page : page.gt("id", afterId);
    }),
    readAllRelationRows((afterId) => {
      const page = supabase.from("Invoice")
        .select("id,invoiceNumber,totalAmount,currency,invoiceDate")
        .eq("creditsInvoiceId", invoiceId).eq("personId", personId)
        .order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? page : page.gt("id", afterId);
    }),
    readAllRelationRows((afterId) => {
      const page = supabase.from("InvoiceStatusEvent")
        .select("id,fromStatus,toStatus,source,comment,createdAt")
        .eq("invoiceId", invoiceId).order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? page : page.gt("id", afterId);
    }),
  ]);
  if (linesResult.error) fail("Fakturarader", linesResult.error);
  if (allocationsResult.error) fail("Betalningsallokeringar", allocationsResult.error);
  if (creditNotesResult.error) fail("Kreditfakturor", creditNotesResult.error);
  if (historyResult.error) fail("Fakturastatushistorik", historyResult.error);

  const allocations = (allocationsResult.data ?? []).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  const paymentIds = [...new Set(allocations.map((allocation) => allocation.paymentId).filter(Boolean))];
  const paymentById = new Map<string, Record<string, any>>();
  for (let offset = 0; offset < paymentIds.length; offset += 100) {
    const ids = paymentIds.slice(offset, offset + 100);
    const { data: payments, error: paymentError } = await readAllRelationRows((afterId) => {
      const page = supabase.from("Payment")
        .select("id,amount,currency,paidAt,method,reference")
        .in("id", ids).order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? page : page.gt("id", afterId);
    });
    if (paymentError) fail("Betalningar", paymentError);
    for (const payment of payments ?? []) paymentById.set(String(payment.id), payment);
  }

  const contract = invoiceRow.contractId
    ? await getMyContract(String(invoiceRow.contractId))
    : null;
  return {
    ...invoiceRow,
    contract,
    lines: (linesResult.data ?? []).sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id)),
    paymentAllocations: allocations.map((allocation) => ({
      ...allocation,
      payment: paymentById.get(String(allocation.paymentId)) ?? null,
    })).filter((allocation) => allocation.payment),
    creditNotes: (creditNotesResult.data ?? []).sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate) || a.id.localeCompare(b.id)),
    statusHistory: (historyResult.data ?? []).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)),
  };
}

export async function getMyMaintenanceRequest(
  personId: string,
  requestId: string
): Promise<Record<string, any> | null> {
  const supabase = await createServerSupabaseClient();
  const { data: request, error } = await supabase
    .from("MaintenanceRequest")
    .select("id,organizationId,unitId,propertyId,requestNumber,title,description,category,subcategory,room,discoveredAt,status,priority,isEmergency,masterKeyAllowed,petsInHome,createdAt")
    .eq("id", requestId)
    .eq("personId", personId)
    .maybeSingle();
  if (error) fail("Felanmälan", error);
  if (!request) return null;

  const [commentsResult, historyResult, documentResult, locations] = await Promise.all([
    readAllRelationRows((afterId) => {
      const page = supabase.from("MaintenanceComment")
        .select("id,authorName,body,createdAt")
        .eq("requestId", requestId).eq("isInternal", false)
        .order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? page : page.gt("id", afterId);
    }),
    readAllRelationRows((afterId) => {
      const page = supabase.from("MaintenanceStatusEvent")
        .select("id,fromStatus,toStatus,comment,createdAt")
        .eq("requestId", requestId).order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? page : page.gt("id", afterId);
    }),
    readAllRelationRows((afterId) => {
      const page = supabase.from("Document")
        .select("id,title,fileName,mimeType,sizeBytes,storageKey,createdAt")
        .eq("maintenanceRequestId", requestId).eq("personId", personId)
        .is("archivedAt", null).order("id").limit(RELATION_PAGE_SIZE);
      return afterId === null ? page : page.gt("id", afterId);
    }),
    attachMaintenanceLocations([request]),
  ]);
  if (commentsResult.error) fail("Felanmälanskommentarer", commentsResult.error);
  if (historyResult.error) fail("Felanmälanshistorik", historyResult.error);
  if (documentResult.error) fail("Felanmälansbilagor", documentResult.error);
  const attachments = (documentResult.data ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  return {
    ...(request as unknown as Record<string, any>),
    unit: locations[0].unit,
    property: locations[0].property,
    comments: (commentsResult.data ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
    statusHistory: (historyResult.data ?? []).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
    attachments,
  };
}

export const MESSAGE_PAGE_SIZE = 50;

export async function listMyMessagesAndNotifications(
  personId: string,
  messageOffset = 0,
  notificationOffset = 0
): Promise<{
  messages: Record<string, any>[];
  notifications: Record<string, any>[];
  hasOlderMessages: boolean;
  hasOlderNotifications: boolean;
}> {
  const supabase = await createServerSupabaseClient();
  const [messagesResult, notificationsResult] = await Promise.all([
    supabase
      .from("Message")
      .select("id,senderPersonId,subject,body,readAt,createdAt")
      .eq("recipientPersonId", personId)
      .order("createdAt", { ascending: false })
      .order("id", { ascending: false })
      .range(messageOffset, messageOffset + MESSAGE_PAGE_SIZE),
    supabase
      .from("Notification")
      .select("id,title,body,readAt,createdAt")
      .eq("personId", personId)
      .order("createdAt", { ascending: false })
      .order("id", { ascending: false })
      .range(notificationOffset, notificationOffset + MESSAGE_PAGE_SIZE),
  ]);
  if (messagesResult.error) fail("Meddelanden", messagesResult.error);
  if (notificationsResult.error) fail("Notiser", notificationsResult.error);

  const messages = (messagesResult.data ?? []).slice(0, MESSAGE_PAGE_SIZE) as Record<string, any>[];
  const senderIds = [...new Set(messages.map((message) => message.senderPersonId).filter(Boolean))];
  const senderById = new Map<string, Record<string, any>>();
  if (senderIds.length > 0) {
    const admin = createAdminClient();
    const { data: senders, error: senderError } = await admin
      .from("Person")
      .select("id,firstName,lastName")
      .in("id", senderIds);
    if (senderError) fail("Meddelandeavsändare", senderError);
    for (const sender of senders ?? []) senderById.set(String(sender.id), sender);
  }
  return {
    messages: messages.map((message) => ({
      ...message,
      sender: message.senderPersonId
        ? senderById.get(String(message.senderPersonId)) ?? null
        : null,
    })),
    notifications: (notificationsResult.data ?? []).slice(0, MESSAGE_PAGE_SIZE),
    hasOlderMessages: (messagesResult.data?.length ?? 0) > MESSAGE_PAGE_SIZE,
    hasOlderNotifications: (notificationsResult.data?.length ?? 0) > MESSAGE_PAGE_SIZE,
  };
}

export async function markMyMessagesAndNotificationsRead(personId: string, messageIds: string[], notificationIds: string[]) {
  const supabase = await createServerSupabaseClient();
  const readAt = new Date().toISOString();
  const [messageResult, notificationResult] = await Promise.all([
    messageIds.length ? supabase
      .from("Message")
      .update({ readAt })
      .eq("recipientPersonId", personId)
      .in("id", messageIds)
      .is("readAt", null) : { error: null },
    notificationIds.length ? supabase
      .from("Notification")
      .update({ readAt })
      .eq("personId", personId)
      .in("id", notificationIds)
      .is("readAt", null) : { error: null },
  ]);
  if (messageResult.error) fail("Läskvitto för meddelanden", messageResult.error);
  if (notificationResult.error) fail("Läskvitto för notiser", notificationResult.error);
}

export async function listMyApplications(options?: {
  statuses?: string[];
  limit?: number;
}): Promise<Record<string, any>[]> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("current_person_application_catalog", {
    p_statuses: options?.statuses ?? null,
    p_limit: Math.min(200, Math.max(1, options?.limit ?? 100)),
  });
  if (error) fail("Ansökningar", error);
  return (Array.isArray(data) ? data : [])
    .map((row) => row && typeof row === "object" && "payload" in row ? row.payload : null)
    .filter((row): row is Record<string, any> => Boolean(row) && typeof row === "object");
}

export async function listMyApplicationPage(page: number, statuses?: string[]) {
  const client = await createServerSupabaseClient();
  const safePage = Number.isSafeInteger(page) && page > 0 && page <= 100_000 ? page : 1;
  const { data, error } = await client.rpc("current_person_application_catalog_page", {
    p_statuses: statuses ?? null, p_offset: (safePage - 1) * 50, p_limit: 50,
  });
  if (error) fail("Ansökningshistorik", error);
  const result = data as { items?: Record<string, any>[]; total?: number } | null;
  return { items: result?.items ?? [], total: result?.total ?? 0 };
}

export type ViewingBookingDetail = ViewingBooking & { endsAt: string; address: string; city: string };
export async function listMyViewingBookingDetails(input: { bookingId?: string; page?: number } = {}): Promise<ViewingBookingDetail[]> {
  const client = await createServerSupabaseClient();
  const page = Number.isSafeInteger(input.page) && input.page! > 0 && input.page! <= 100_000 ? input.page! : 1;
  const { data, error } = await client.rpc("current_person_viewing_booking_details", { p_booking_id: input.bookingId ?? null, p_offset: (page - 1) * 50 });
  if (error) fail("Visningsinformation", error);
  return (data ?? []) as ViewingBookingDetail[];
}

export interface ViewingBooking {
  id: string;
  viewingId: string;
  listingTitle: string;
  startsAt: string;
  location: string | null;
  status: "BOOKED" | "WAITLISTED";
}

export async function listMyViewingBookings(input: { listingId?: string; offset?: number } = {}) {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("current_person_viewing_bookings", {
    p_listing_id: input.listingId ?? null,
    p_offset: input.offset ?? 0,
  });
  if (error) fail("Visningsbokningar", error);
  return (data ?? []) as ViewingBooking[];
}

export async function listMyUpcomingViewings(limit = 3) {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("current_person_upcoming_viewings", {
    p_limit: Math.min(20, Math.max(1, limit)),
  });
  if (error) fail("Kommande visningar", error);
  return (data ?? []) as Record<string, any>[];
}

export async function getMyPortalCounts(personId: string) {
  const supabase = await createServerSupabaseClient();
  const [messages, favorites, searches, notifications, unpaidInvoices, activeRequests, activeApplications] = await Promise.all([
    supabase
      .from("Message")
      .select("id", { count: "exact", head: true })
      .eq("recipientPersonId", personId)
      .is("readAt", null),
    supabase
      .from("Favorite")
      .select("id", { count: "exact", head: true })
      .eq("personId", personId),
    supabase
      .from("SavedSearch")
      .select("id", { count: "exact", head: true })
      .eq("personId", personId),
    supabase
      .from("Notification")
      .select("id,title,body,createdAt", { count: "exact" })
      .eq("personId", personId)
      .is("readAt", null)
      .order("createdAt", { ascending: false })
      .limit(5),
    supabase.from("Invoice").select("id", { count: "exact", head: true })
      .eq("personId", personId).in("status", UNPAID_INVOICE_STATUSES).eq("hasOpenDebit", true),
    supabase.from("MaintenanceRequest").select("id", { count: "exact", head: true })
      .eq("personId", personId).not("status", "in", "(CLOSED,REJECTED)"),
    supabase.rpc("current_person_active_application_count"),
  ]);
  if (unpaidInvoices.error) fail("Obetalda fakturor", unpaidInvoices.error);
  if (activeRequests.error) fail("Aktiva felanmälningar", activeRequests.error);
  if (activeApplications.error) fail("Pågående ansökningar", activeApplications.error);
  if (messages.error) fail("Olästa meddelanden", messages.error);
  if (favorites.error) fail("Favoritantal", favorites.error);
  if (searches.error) fail("Bevakningsantal", searches.error);
  if (notifications.error) fail("Portalnotiser", notifications.error);
  return {
    unpaidInvoiceCount: unpaidInvoices.count ?? 0,
    activeRequestCount: activeRequests.count ?? 0,
    activeApplicationCount: Number(activeApplications.data ?? 0),
    unreadMessages: messages.count ?? 0,
    unreadNotifications: notifications.count ?? 0,
    favoritesCount: favorites.count ?? 0,
    savedSearchesCount: searches.count ?? 0,
    notifications: notifications.data ?? [],
  };
}

async function updateMyFavorite(
  command: "toggle_favorite" | "set_favorite",
  parameters: { p_listing_id: string; p_favorite?: boolean },
) {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc(command, parameters);
  if (error?.message.includes("listing_not_found")) {
    throw new Error("Annonsen hittades inte.");
  }
  if (error) fail("Favorituppdatering", error);
  if (typeof data !== "boolean" || (command === "set_favorite" && data !== parameters.p_favorite)) {
    throw new Error("Favorituppdateringen kunde inte bekräftas. Kontrollera listan.");
  }
  return data;
}

export async function toggleMyFavorite(listingId: string) {
  return updateMyFavorite("toggle_favorite", { p_listing_id: listingId });
}

export async function setMyFavorite(listingId: string, favorite: boolean) {
  return updateMyFavorite("set_favorite", { p_listing_id: listingId, p_favorite: favorite });
}

export async function createMySavedSearch(input: {
  organizationId: string;
  personId: string;
  name: string;
  criteria: Record<string, string>;
}) {
  const supabase = await createServerSupabaseClient();
  // Canonicalize at the persistence boundary as well as the public route.
  const criteria = normalizeSavedSearch(input.criteria);
  const id = sha256(JSON.stringify([input.organizationId, input.personId, criteria]));
  const { data, error } = await supabase
    .from("SavedSearch")
    .upsert({
      id,
      organizationId: input.organizationId,
      personId: input.personId,
      name: input.name,
      criteria,
      emailAlerts: false,
    }, { onConflict: "id", ignoreDuplicates: true })
    .select("id");
  if (error) fail("Skapa bevakning", error);
  if (!Array.isArray(data) || data.length > 1 || (data.length === 1 && data[0].id !== id)) {
    throw new Error("Sparandet kunde inte bekräftas.");
  }
  if (data.length === 0) {
    // An ignored conflict is not proof that the caller owns a matching row.
    const existing = await supabase.from("SavedSearch").select("id,criteria")
      .eq("organizationId", input.organizationId).eq("personId", input.personId).eq("id", id).maybeSingle();
    if (existing.error || savedSearchReceiptId(existing.data) !== id ||
        !existing.data?.criteria || typeof existing.data.criteria !== "object" || Array.isArray(existing.data.criteria) || JSON.stringify(normalizeSavedSearch(existing.data.criteria as Record<string, unknown>)) !== JSON.stringify(criteria)) {
      throw new Error("Sparandet kunde inte bekräftas.");
    }
  }
  return { id, created: data.length === 1 };
}

export async function deleteMySavedSearch(personId: string, id: string) {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("SavedSearch")
    .delete()
    .eq("id", id)
    .eq("personId", personId)
    .select("id");
  if (error) fail("Ta bort bevakning", error);
  if (!Array.isArray(data) || data.length > 1 || (data.length === 1 && data[0].id !== id)) {
    throw new Error("Borttagningen kunde inte bekräftas. Kontrollera listan.");
  }
  return data.length === 1;
}

export async function getMyGdprExport(organizationId: string, personId: string) {
  const { data, error } = await createAdminClient().rpc("portal_person_export", {
    p_organization_id: organizationId,
    p_person_id: personId,
  });
  if (error) fail("Registerutdrag", error);
  return data;
}

export async function hasMySavedSearch(organizationId:string, personId:string, criteria:Record<string,string>) {
 const client=await createServerSupabaseClient();
 const id=sha256(JSON.stringify([organizationId,personId,normalizeSavedSearch(criteria)]));
 const {data,error}=await client.from("SavedSearch").select("id").eq("id",id).eq("personId",personId).maybeSingle();
 if(error) fail("Sparad sökning",error);
 return Boolean(data);
}
