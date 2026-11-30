import { beforeEach, describe, expect, it, vi } from "vitest";

const { from, adminFrom } = vi.hoisted(() => ({ from: vi.fn(), adminFrom: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({ from }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: adminFrom }) }));
import { getMyInvoice, getMyMaintenanceRequest } from "@/lib/repositories/portal-records";

type Row = Record<string, any>;
const records = new Map<string, Row[]>();
const requests: { table: string; after: string | null; ids: string[] | null }[] = [];
let failedPage: string | null;

function query(table: string) {
  const equals: [string, unknown][] = [];
  let after: string | null = null;
  let ids: string[] | null = null;
  let columns: string[] = [];
  let limit = 37; // Deliberately below the requested page size, as in PostgREST.
  const execute = (single = false) => {
    requests.push({ table, after, ids });
    if (table === failedPage && after !== null) return { data: null, error: { code: "57014" } };
    const rows = (records.get(table) ?? [])
      .filter(row => equals.every(([key, value]) => row[key] === value))
      .filter(row => ids === null || ids.includes(row.id))
      .filter(row => after === null || row.id > after)
      .sort((a, b) => a.id.localeCompare(b.id))
      .slice(0, Math.min(37, limit))
      .map(row => Object.fromEntries(columns.map(key => [key, row[key]])));
    return { data: single ? rows[0] ?? null : rows, error: null };
  };
  const builder = {
    select: vi.fn((value: string) => { columns = value.split(","); return builder; }),
    eq: vi.fn((key: string, value: unknown) => { equals.push([key, value]); return builder; }),
    is: vi.fn((key: string, value: unknown) => { equals.push([key, value]); return builder; }),
    in: vi.fn((_key: string, value: string[]) => { ids = value; return builder; }),
    gt: vi.fn((_key: string, value: string) => { after = value; return builder; }),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn((value: number) => { limit = value; return builder; }),
    maybeSingle: vi.fn(async () => execute(true)),
    then: (resolve: (value: ReturnType<typeof execute>) => unknown) => Promise.resolve(execute()).then(resolve),
  };
  return builder;
}

const id = (index: number) => String(index).padStart(5, "0");
const time = (index: number) => new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString();

beforeEach(() => {
  vi.clearAllMocks();
  records.clear(); requests.length = 0; failedPage = null;
  from.mockImplementation(query);
  adminFrom.mockImplementation(query);
});

describe("complete, scoped portal details", () => {
  it("preserves all invoice lines, payments, credits and status events under a server cap", async () => {
    const total = 1201;
    records.set("Invoice", [
      { id: "owned", personId: "person", contractId: null },
      ...Array.from({ length: total }, (_, i) => ({ id: `credit-${id(i)}`, personId: "person", creditsInvoiceId: "owned", invoiceDate: time(i), invoiceNumber: i })),
      { id: "foreign-credit", personId: "other", creditsInvoiceId: "owned", invoiceDate: time(total) },
    ]);
    records.set("InvoiceLine", Array.from({ length: total }, (_, i) => ({ id: id(i), invoiceId: "owned", sortOrder: total - i, amount: i })));
    records.set("PaymentAllocation", Array.from({ length: total }, (_, i) => ({ id: id(i), invoiceId: "owned", paymentId: `payment-${id(i)}`, createdAt: time(i) })));
    records.set("Payment", Array.from({ length: total }, (_, i) => ({ id: `payment-${id(i)}`, amount: i, currency: "SEK" })));
    records.set("InvoiceStatusEvent", Array.from({ length: total }, (_, i) => ({ id: id(i), invoiceId: "owned", createdAt: time(i), toStatus: "SENT" })));
    records.get("InvoiceLine")!.push({ id: "foreign", invoiceId: "other", sortOrder: 0 });

    const result = await getMyInvoice("person", "owned");
    expect(result?.lines).toHaveLength(total);
    expect(result?.lines[0].id).toBe(id(total - 1));
    expect(result?.lines.at(-1).id).toBe(id(0));
    expect(result?.paymentAllocations).toHaveLength(total);
    expect(result?.paymentAllocations[0].payment.amount).toBe(total - 1);
    expect(result?.creditNotes).toHaveLength(total);
    expect(result?.creditNotes[0].invoiceNumber).toBe(total - 1);
    expect(result?.statusHistory).toHaveLength(total);
    expect(result?.statusHistory[0].id).toBe(id(total - 1));
    expect(requests.filter(request => request.table === "Payment").every(request => request.ids!.length <= 100)).toBe(true);
    expect(adminFrom).not.toHaveBeenCalled();
  });

  it("keeps complete chronological maintenance history and excludes internal or foreign data", async () => {
    records.set("MaintenanceRequest", [{ id: "owned", personId: "person", organizationId: "org", unitId: null, propertyId: null }]);
    const rows = Array.from({ length: 1005 }, (_, i) => ({ id: id(i), requestId: "owned", createdAt: time(1005 - i), isInternal: false }));
    records.set("MaintenanceComment", [...rows, { id: "internal", requestId: "owned", isInternal: true }, { id: "foreign", requestId: "other", isInternal: false }]);
    records.set("MaintenanceStatusEvent", rows);
    records.set("Document", [
      { id: "a", maintenanceRequestId: "owned", personId: "person", archivedAt: null, createdAt: time(2) },
      { id: "b", maintenanceRequestId: "owned", personId: "person", archivedAt: null, createdAt: time(1) },
      { id: "archived", maintenanceRequestId: "owned", personId: "person", archivedAt: time(0), createdAt: time(0) },
      { id: "foreign", maintenanceRequestId: "owned", personId: "other", archivedAt: null, createdAt: time(0) },
    ]);

    const result = await getMyMaintenanceRequest("person", "owned");
    expect(result?.comments).toHaveLength(1005);
    expect(result?.statusHistory).toHaveLength(1005);
    expect(result?.comments[0].id).toBe(id(1004));
    expect(result?.statusHistory.at(-1).id).toBe(id(0));
    expect(result?.attachments.map((row: Row) => row.id)).toEqual(["b", "a"]);
    expect(adminFrom).not.toHaveBeenCalled();
  });

  it.each(["InvoiceLine", "PaymentAllocation", "Payment", "InvoiceStatusEvent"])("rejects an incomplete invoice when a later %s page fails", async table => {
    records.set("Invoice", [{ id: "owned", personId: "person", contractId: null }]);
    for (const relation of ["InvoiceLine", "PaymentAllocation", "InvoiceStatusEvent"]) {
      records.set(relation, Array.from({ length: 40 }, (_, i) => ({ id: id(i), invoiceId: "owned", paymentId: id(i), sortOrder: i, createdAt: time(i) })));
    }
    records.set("Payment", Array.from({ length: 40 }, (_, i) => ({ id: id(i), amount: i })));
    failedPage = table;
    await expect(getMyInvoice("person", "owned")).rejects.toThrow("57014");
  });

  it("does not load relations before ownership is established", async () => {
    records.set("Invoice", [{ id: "foreign", personId: "other" }]);
    records.set("MaintenanceRequest", [{ id: "foreign", personId: "other" }]);
    expect(await getMyInvoice("person", "foreign")).toBeNull();
    expect(await getMyMaintenanceRequest("person", "foreign")).toBeNull();
    expect(requests.map(request => request.table)).toEqual(["Invoice", "MaintenanceRequest"]);
  });
});
