import { describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/auth/saved-searches/route";
import { describeSavedSearch, normalizeSavedSearch, savedSearchHref } from "@/lib/saved-search";
import { NextRequest } from "next/server";

const { upsert, select } = vi.hoisted(() => {
  const select = vi.fn();
  return { select, upsert: vi.fn(() => ({ select })) };
});

vi.mock("@/lib/auth", () => ({
  getCurrentUser: async () => ({ personId: "person-1", organizationId: "org-1" }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({ from: () => ({ upsert }) }),
}));

describe("saved listing searches", () => {
  it("distinguishes categories and sort orders using Swedish labels", () => {
    expect(describeSavedSearch({ basePath: "/parkering", city: "Motala", sort: "rent_asc", elevator: "1" }))
      .toBe("Sökningen är inte längre tillgänglig");
    expect(describeSavedSearch({ basePath: "/till-salu", city: "Motala", sort: "price_desc", elevator: "1" }))
      .toBe("Sökningen är inte längre tillgänglig");
  });

  it("FAD-172: labels active filters, Swedish currency, area and sort without internal keys", () => {
    const text = describeSavedSearch({basePath:"/lediga-bostader",rentMax:"8000",areaMin:"45",balcony:"1",sort:"rent_asc"});
    expect(text.replace(/\s/gu," ")).toBe("Hyresbostäder · Hyra till: 8 000 kr · Minsta yta: 45 m² · Balkong · Lägsta hyra först");
    expect(text).not.toContain("rentMax");
  });
  it("FAD-234: equivalent amount representations and irrelevant fields normalize to one identity", () => {
    expect(normalizeSavedSearch({basePath:"/lokaler",rentMax:"08000.00",sort:"latest",page:"9",student:"1"}))
      .toEqual(normalizeSavedSearch({basePath:"/lokaler",rentMax:"8000"}));
  });
  it("drops page, default sort and irrelevant filters before recreating a legacy link", () => {
    const criteria = normalizeSavedSearch({
      basePath: "/lokaler", city: " Vadstena ", student: "1", sort: "latest", page: "3", extra: "ignored",
    });
    expect(criteria).toEqual({ basePath: "/lokaler", city: "Vadstena" });
    expect(savedSearchHref(criteria)).toBe("/lokaler?city=Vadstena");
  });

  it("uses the same conflict key for repeated saves with reordered criteria", async () => {
    select.mockResolvedValueOnce({ data: [{ id: "inserted" }], error: null });
    select.mockResolvedValueOnce({ data: [], error: null });
    const request = (criteria: Record<string, string>) => new NextRequest(
      "https://example.test/api/auth/saved-searches",
      { method: "POST", body: JSON.stringify({ name: "Min sökning", criteria }) },
    );
    const first = await POST(request({ city: "Vadstena", basePath: "/lokaler", q: "lager" }));
    const replay = await POST(request({ q: "lager", basePath: "/lokaler", city: "Vadstena", page: "2" }));
    expect(first.status).toBe(201);
    expect(replay.status).toBe(200);
    expect(await first.json()).toEqual(await replay.json());
    expect(upsert).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        emailAlerts: false,
        criteria: { basePath: "/lokaler", q: "lager", city: "Vadstena" },
      }),
      { onConflict: "id", ignoreDuplicates: true },
    );
  });
});
