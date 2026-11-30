import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from }) }));

import { getApiInvoice, listApiInvoices } from "@/lib/repositories/external-api-records";

describe("external invoice relations", () => {
  it("returns all invoice lines when the database caps pages below the requested size", async () => {
    const allLines = Array.from({ length: 1201 }, (_, index) => ({
      id: String(index),
      invoiceId: "invoice",
      sortOrder: index,
    }));
    const range = vi.fn((from: number, to: number) => Promise.resolve({
      data: allLines.slice(from, Math.min(to + 1, from + 400)),
      count: allLines.length,
      error: null,
    }));
    const lineQuery = {
      select: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range,
    };
    from.mockImplementation((table: string) => {
      if (table === "InvoiceLine") return lineQuery;
      return {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        in: vi.fn().mockReturnThis(),
        order: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: { id: "invoice" }, error: null }),
        limit: vi.fn().mockResolvedValue({ data: [], error: null }),
      };
    });

    const invoice = await getApiInvoice("organization", "invoice");
    expect(invoice?.lines).toEqual(allLines);
    expect(range.mock.calls.map(([from]) => from)).toEqual([0, 400, 800, 1200]);
    expect(lineQuery.order).toHaveBeenCalledWith("id", { ascending: true });
  });
  it("returns all external references using the last actual ID as cursor", async () => {
    const references = Array.from({ length: 1201 }, (_, index) => ({
      id: String(index).padStart(5, "0"),
      invoiceId: "invoice",
      externalId: "ref-" + index,
    }));
    const cursors: string[] = [];
    from.mockImplementation((table: string) => {
      if (table === "InvoiceLine") {
        return {
          select: vi.fn().mockReturnThis(),
          in: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
          range: vi.fn().mockResolvedValue({ data: [], count: 0, error: null }),
        };
      }
      if (table === "ExternalReference") {
        let cursor = "";
        const result = () => ({
          data: references.filter(row => row.id > cursor).slice(0, 400),
          error: null,
        });
        const query = {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          in: vi.fn().mockReturnThis(),
          order: vi.fn().mockReturnThis(),
          limit: vi.fn().mockReturnThis(),
          gt: vi.fn((_field: string, value: string) => {
            cursor = value;
            cursors.push(value);
            return query;
          }),
          then: (resolve: (value: ReturnType<typeof result>) => void) =>
            Promise.resolve(result()).then(resolve),
        };
        return query;
      }
      return {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: { id: "invoice" }, error: null }),
      };
    });
    const invoice = await getApiInvoice("organization", "invoice");
    expect(invoice?.externalReferences).toEqual(references);
    expect(cursors).toEqual(["00399", "00799", "01199", "01200"]);
  });
});

it("preserves credit origin and excludes foreign references in invoice list and detail", async () => {
  const original = { id: "original", organizationId: "a", isCreditNote: false, creditsInvoiceId: null };
  const credit = { id: "credit", organizationId: "a", isCreditNote: true, creditsInvoiceId: "original" };
  const own = { id: "1", organizationId: "a", invoiceId: "credit", entityType: "credit_note", externalId: "credit-external" };
  const originalRef = { ...own, id: "2", invoiceId: "original", entityType: "invoice", externalId: "original-external" };
  const foreign = { ...own, id: "3", organizationId: "b", externalId: "foreign" };
  from.mockImplementation((table: string) => {
    let organizationId = "";
    let invoiceId = "";
    let ids: string[] = [];
    let types: string[] = [];
    let afterId = "";
    const referenceRows = () => [own, originalRef, foreign].filter(row =>
      row.organizationId === organizationId && ids.includes(row.invoiceId) &&
      types.includes(row.entityType) && row.id > afterId);
    const query = {
      select: () => query,
      eq: (field: string, value: string) => {
        if (field === "organizationId") organizationId = value;
        if (field === "id") invoiceId = value;
        return query;
      },
      in: (field: string, values: string[]) => {
        if (field === "invoiceId") ids = values;
        if (field === "entityType") types = values;
        return query;
      },
      order: () => query,
      limit: () => query,
      gt: (_field: string, value: string) => { afterId = value; return query; },
      range: async () => table === "Invoice"
        ? { data: [original, credit].filter(row => row.organizationId === organizationId), count: 2, error: null }
        : { data: [], count: 0, error: null },
      maybeSingle: async () => ({
        data: [original, credit].find(row => row.organizationId === organizationId && row.id === invoiceId) ?? null,
        error: null,
      }),
      then: (resolve: (result: unknown) => void) => resolve({ data: referenceRows(), error: null }),
    };
    return query;
  });

  const list = await listApiInvoices({
    organizationId: "a", skip: 0, take: 10, order: { column: "invoiceDate", ascending: true },
  });
  expect(list.items).toMatchObject([
    { id: "original", isCreditNote: false, creditsInvoiceId: null, externalReferences: [originalRef] },
    { id: "credit", isCreditNote: true, creditsInvoiceId: "original", externalReferences: [own] },
  ]);
  expect(await getApiInvoice("a", "credit")).toEqual(list.items[1]);
  expect(await getApiInvoice("b", "credit")).toBeNull();
});

it("FAD-120: absent counts never truncate a capped page, and duplicate lines fail closed",async()=>{const line={id:"line",invoiceId:"invoice",sortOrder:1};const range=vi.fn().mockResolvedValueOnce({data:[line],count:null,error:null}).mockResolvedValueOnce({data:[{...line,id:"second"}],count:null,error:null}).mockResolvedValueOnce({data:[],count:null,error:null});from.mockImplementation((table:string)=>({select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),in:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),range,maybeSingle:vi.fn().mockResolvedValue({data:{id:"invoice"},error:null}),limit:vi.fn().mockResolvedValue({data:[],error:null})}));expect((await getApiInvoice("org","invoice"))?.lines).toHaveLength(2);expect(range.mock.calls.map(call=>call[0])).toEqual([0,1,2]);range.mockReset().mockResolvedValueOnce({data:[line],count:null,error:null}).mockResolvedValueOnce({data:[line],count:null,error:null});await expect(getApiInvoice("org","invoice")).rejects.toThrow("upprepad");});
