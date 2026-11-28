import { describe, expect, it, vi, beforeEach } from "vitest";
import { reportCsv } from "@/lib/report-csv";
import { respondToOfferAction } from "@/app/(portal)/mina-sidor/ansokningar/actions";
import { parse } from "csv-parse/sync";

const { respond } = vi.hoisted(() => ({ respond: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => ({ organizationId: "org", personId: "person", id: "user" }) }));
vi.mock("@/lib/services/applications", () => ({ respondToOffer: respond }));
vi.mock("@/lib/repositories/rental-operations", () => ({ withdrawRentalApplication: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

describe("FAD-233 offer response", () => {
  beforeEach(() => respond.mockReset());
  it.each([null, "", "unexpected", "ACCEPT"])("rejects %s without changing the offer", async response => {
    const form = new FormData();
    form.set("offerId", "offer");
    form.set("idempotencyKey", "9ef48576-6481-4151-a8a8-056b7070d317");
    if (response !== null) form.set("response", response);
    expect((await respondToOfferAction({status:"idle"}, form)).status).toBe("error");
    expect(respond).not.toHaveBeenCalled();
  });
  it.each([["accept",true],["decline",false]] as const)("handles explicit %s", async (response, accept) => {
    respond.mockResolvedValue({});
    const form = new FormData();
    form.set("offerId", "offer");
    form.set("idempotencyKey", "9ef48576-6481-4151-a8a8-056b7070d317");
    form.set("response", response);
    expect((await respondToOfferAction({status:"idle"}, form)).status).toBe("success");
    expect(respond).toHaveBeenCalledWith("org","offer","person",accept,expect.any(Object));
  });
});
describe("FAD-190 spreadsheet safety", () => {
  it("escapes formula-like text without changing numeric fields", () => {
    const row = ["=1+1", "  @SUM(A1)", "+123", "-123", "\t=1", -123, 0, "Gatan 1", null];
    expect(parse(reportCsv([row]), {bom:true,delimiter:";"})).toEqual([["'=1+1","'  @SUM(A1)","'+123","'-123","'\t=1","-123","0","Gatan 1",""]]);
  });
});
