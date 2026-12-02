import { describe, expect, it, vi } from "vitest";

const { createAdminClient } = vi.hoisted(() => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient }));

import { listAdminInvoiceReportPeriods, listAdminUnitReportRows } from "@/lib/repositories/admin-report-export";

describe("unit report export", () => {
  it("only enriches the selected IDs, including exports larger than two batches", async () => {
    const rows = Array.from({ length: 1201 }, (_, index) => ({
      id: String(index).padStart(4, "0"),
      unitNumber: String(1200 - index).padStart(4, "0"),
      contractNumber: `C-${index}`,
    }));
    const selected = rows.filter(row => Number(row.id) % 2 === 0);
    const batches: string[][] = [];
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      in: vi.fn((_, ids: string[]) => {
        batches.push(ids);
        return Promise.resolve({ data: rows.filter(row => ids.includes(row.id)), error: null });
      }),
    };
    const from = vi.fn(() => query);
    createAdminClient.mockReturnValue({ from });

    const result = await listAdminUnitReportRows("our-organization", selected.map(row => row.id));
    expect(result).toHaveLength(601);
    expect(result[0]).toMatchObject({ id: "1200", unitNumber: "0000", contractNumber: "C-1200" });
    expect(result.at(-1)).toMatchObject({ id: "0000", unitNumber: "1200", contractNumber: "C-0" });
    expect(batches.flat()).toEqual(selected.map(row => row.id));
    expect(from).toHaveBeenCalledTimes(7);
    expect(from).toHaveBeenCalledWith("admin_unit_report_export");
    expect(query.eq.mock.calls).toEqual(Array(7).fill(["organizationId", "our-organization"]));
  });

  it("rejects missing, duplicate or out-of-selection enrichment rows", async () => {
    const row = { id: "same", unitNumber: "1", contractNumber: "C" };
    const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockResolvedValueOnce({ data: [row, row], error: null })
        .mockResolvedValueOnce({ data: [{ ...row, id: "not-selected" }], error: null })
        .mockResolvedValueOnce({ data: [], error: null }) };
    createAdminClient.mockReturnValue({ from: () => query });
    await expect(listAdminUnitReportRows("org", ["same"])).rejects.toThrow("upprepad");
    await expect(listAdminUnitReportRows("org", ["same"])).rejects.toThrow("oväntad");
    await expect(listAdminUnitReportRows("org", ["same"])).rejects.toThrow("urval har ändrats");
  });
});

describe("invoice report export", () => {
  it("preserves legitimately absent period values but rejects missing or duplicate rows", async () => {
    const row = { id: "invoice", periodStart: null, periodEnd: null };
    const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockResolvedValueOnce({ data: [row], error: null })
        .mockResolvedValueOnce({ data: [], error: null })
        .mockResolvedValueOnce({ data: [row, row], error: null }) };
    createAdminClient.mockReturnValue({ from: () => query });

    await expect(listAdminInvoiceReportPeriods("org", ["invoice"])).resolves.toEqual(new Map([["invoice", row]]));
    await expect(listAdminInvoiceReportPeriods("org", ["invoice"])).rejects.toThrow("urval har ändrats");
    await expect(listAdminInvoiceReportPeriods("org", ["invoice"])).rejects.toThrow("upprepad");
    expect(query.eq).toHaveBeenCalledWith("organizationId", "org");
    expect(query.in).toHaveBeenCalledWith("id", ["invoice"]);
  });
});
