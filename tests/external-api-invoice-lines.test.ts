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
        maybeSingle: vi.fn().mockResolvedValue({ data: { id: "invoice" }, error: null }),
        limit: vi.fn().mockResolvedValue({ data: [], error: null }),
      };
    });

    const invoice = await getApiInvoice("organization", "invoice");
    expect(invoice?.lines).toEqual(allLines);
    expect(range.mock.calls.map(([from]) => from)).toEqual([0, 400, 800, 1200]);
    expect(lineQuery.order).toHaveBeenCalledWith("id", { ascending: true });
  });
});
