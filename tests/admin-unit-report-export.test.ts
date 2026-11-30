import { describe, expect, it, vi } from "vitest";

const { createAdminClient } = vi.hoisted(() => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient }));

import { listAdminUnitReportRows } from "@/lib/repositories/admin-report-export";

describe("unit report export", () => {
  it("continues beyond two full pages and retains every row and contract", async () => {
    const rows = Array.from({ length: 1201 }, (_, index) => ({
      id: String(index).padStart(4, "0"),
      unitNumber: String(1200 - index).padStart(4, "0"),
      contractNumber: `C-${index}`,
    }));
    const cursors: (string | undefined)[] = [];

    const query = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      order: vi.fn(() => query),
      limit: vi.fn(() => query),
      gt: vi.fn((_, id: string) => { cursors.push(id); return query; }),
      then: (resolve: (response: { data: typeof rows; error: null }) => void) => {
        const cursor = cursors.at(-1);
        const remaining = cursor === undefined ? rows : rows.filter((row) => row.id > cursor);
        resolve({ data: remaining.slice(0, 500), error: null });
      },
    };
    const from = vi.fn(() => query);
    createAdminClient.mockReturnValue({ from });

    const result = await listAdminUnitReportRows("our-organization");

    expect(result).toHaveLength(1201);
    expect(result[0]).toMatchObject({ id: "1200", unitNumber: "0000", contractNumber: "C-1200" });
    expect(result.at(-1)).toMatchObject({ id: "0000", unitNumber: "1200", contractNumber: "C-0" });
    expect(cursors).toEqual(["0499", "0999", "1200"]);
    expect(from).toHaveBeenCalledTimes(4);
    expect(from).toHaveBeenCalledWith("admin_unit_report_export");
    expect(query.eq.mock.calls).toEqual(Array(4).fill(["organizationId", "our-organization"]));
  });
});

it("FAD-009: repeated pages cannot produce a truncated or duplicated successful report",async()=>{const row={id:"same",unitNumber:"1",contractNumber:"C"};const query={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),limit:vi.fn().mockReturnThis(),gt:vi.fn().mockReturnThis(),then:(resolve:(x:unknown)=>void)=>resolve({data:[row],error:null})};createAdminClient.mockReturnValue({from:()=>query});await expect(listAdminUnitReportRows("org")).rejects.toThrow("upprepad");});
