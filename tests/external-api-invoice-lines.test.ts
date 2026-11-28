import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from }) }));

import { getApiInvoice } from "@/lib/repositories/external-api-records";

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
