import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), adminRpc: vi.fn(), user: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({ from: mocks.from, rpc: mocks.rpc }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.adminRpc }) }));
import { listMyApplicationPage, listMyInvoiceHistoryPage, updateMySavedSearch, deleteMySavedSearch, setMyFavorite, toggleMyFavorite, UNPAID_INVOICE_STATUSES } from "@/lib/repositories/portal-records";
import { createEmailSigningChallenge } from "@/lib/repositories/rental-operations";
import { SigningCodeRateLimitError } from "@/lib/signing-code-availability";
import { getContractorCalendar } from "@/lib/repositories/contractor-calendar";

beforeEach(() => { vi.resetAllMocks(); mocks.user.mockResolvedValue({ id: "user", personId: "person", organizationId: "org", supplierId: "supplier", roleSlugs: ["contractor"] }); });
function query(result: unknown) {
  return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), gte: vi.fn().mockReturnThis(), lt: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), range: vi.fn().mockResolvedValue(result), then: (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve) };
}

describe("portal bounded reads and atomic edits", () => {
  it("applies invoice status and date boundaries before range, with the same scope in an out-of-range recount", async () => {
    const first = query({ data: [], error: { code: "PGRST103" }, count: null }), second = query({ data: null, error: null, count: 3 });
    mocks.from.mockReturnValueOnce(first).mockReturnValueOnce(second);
    expect(await listMyInvoiceHistoryPage("person", 5, { status: "unpaid", year: "2026", month: "12" })).toEqual({ items: [], total: 3 });
    for (const q of [first, second]) {
      expect(q.eq).toHaveBeenCalledWith("personId", "person");
      expect(q.in).toHaveBeenCalledWith("status", UNPAID_INVOICE_STATUSES);
      expect(q.eq).toHaveBeenCalledWith("hasOpenDebit", true);
      expect(q.gte).toHaveBeenCalledWith("invoiceDate", "2026-12-01");
      expect(q.lt).toHaveBeenCalledWith("invoiceDate", "2027-01-01");
    }
    expect(first.range).toHaveBeenCalledWith(200, 249);
    expect(second.select).toHaveBeenCalledWith(expect.stringContaining("updatedAt"), { count: "exact", head: true });
    expect(first.in.mock.invocationCallOrder[0]).toBeLessThan(first.range.mock.invocationCallOrder[0]);
  });
  it("requests paid invoices independently of unpaid and normalizes malformed paging", async () => {
    const q = query({ data: [], error: null, count: 0 }); mocks.from.mockReturnValue(q);
    await listMyInvoiceHistoryPage("person", Infinity, { status: "paid", year: "", month: "" });
    expect(q.eq).toHaveBeenCalledWith("status", "PAID"); expect(q.range).toHaveBeenCalledWith(0, 49); expect(q.in).not.toHaveBeenCalled();
  });
  it("requests complete application pages through actor-derived SQL", async () => {
    mocks.rpc.mockResolvedValue({ data: { items: [{ id: "older" }], total: 230 }, error: null });
    expect(await listMyApplicationPage(5, ["CLOSED"])).toEqual({ items: [{ id: "older" }], total: 230 });
    expect(mocks.rpc).toHaveBeenCalledWith("current_person_application_catalog_page", { p_offset: 200, p_limit: 50, p_statuses: ["CLOSED"] });
  });
  it("computes the next saved-search identity and preserves canonical conflict errors", async () => {
    const input = { organizationId: "org", personId: "person", id: "original", name: "New name", criteria: { basePath: "/lokaler", city: "Vadstena" }, expectedUpdatedAt: "2026-01-01T12:00:00" };
    mocks.rpc.mockResolvedValue({ data: { id: "next" }, error: null });
    await updateMySavedSearch(input);
    expect(mocks.rpc).toHaveBeenCalledWith("update_my_saved_search", { p_id: "original", p_next_id: expect.stringMatching(/^[a-f0-9]{64}$/), p_name: "New name", p_criteria: input.criteria, p_expected_updated_at: input.expectedUpdatedAt });
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "PT409", message: "saved_search_already_exists" } });
    expect(await updateMySavedSearch(input)).toMatchObject({ status: 409, error: expect.stringContaining("finns redan") });
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "P0002", message: "saved_search_not_found" } });
    expect(await updateMySavedSearch(input)).toMatchObject({ status: 404 });
  });
  it("does not accept a caller-selected supplier for calendar reads", async () => {
    mocks.rpc.mockResolvedValue({ data: { items: [], days: {}, total: 0 }, error: null });
    await getContractorCalendar("2026-03", "2026-03-29", 2);
    expect(mocks.rpc).toHaveBeenCalledWith("current_contractor_work_order_calendar", { p_month: "2026-03-01", p_day: "2026-03-29", p_offset: 50, p_limit: 50 });
    mocks.user.mockResolvedValue({ organizationId: "org", supplierId: "supplier", roleSlugs: ["tenant"] });
    await expect(getContractorCalendar("2026-03")).rejects.toThrow("Behörighet");
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
});

describe("authoritative signing resend availability", () => {
  const input = { contractId: "contract", personId: "person", codeHash: "opaque", destinationHash: "destination", expiresAt: new Date("2026-11-28T12:10:00Z") };
  it("exposes the actual database reset instant and never issues a challenge after a denial", async () => {
    mocks.adminRpc.mockResolvedValue({ data: { allowed: false, remaining: 0, resetAt: "2026-11-28T12:10:00.123" }, error: null });
    const error = await createEmailSigningChallenge(input).catch(error => error);
    expect(error).toBeInstanceOf(SigningCodeRateLimitError); expect(error.retryAt).toBe("2026-11-28T12:10:00.123Z");
    expect(mocks.adminRpc).toHaveBeenCalledTimes(1);
    expect(mocks.adminRpc).toHaveBeenCalledWith("consume_rate_limit", { p_scope: "signing_otp_issue", p_subject: "person", p_limit: 5, p_window_seconds: 600 });
  });
  it("returns the resend boundary when the last available code is issued", async () => {
    mocks.adminRpc.mockResolvedValueOnce({ data: { allowed: true, remaining: 0, resetAt: "2026-11-28T12:10:00" }, error: null })
      .mockResolvedValueOnce({ data: { challengeId: "challenge", documentHash: "hash" }, error: null });
    expect(await createEmailSigningChallenge(input)).toMatchObject({ challengeId: "challenge", retryAt: "2026-11-28T12:10:00.000Z" });
  });
  it("does not fabricate a retry time when the quota service itself failed", async () => {
    mocks.adminRpc.mockResolvedValue({ data: null, error: { code: "XX000" } });
    const error = await createEmailSigningChallenge(input).catch(error => error);
    expect(error).not.toBeInstanceOf(SigningCodeRateLimitError); expect(error.retryAt).toBeUndefined(); expect(mocks.adminRpc).toHaveBeenCalledTimes(1);
  });
});

it("FAD121/234: update accepts only the new canonical identity and original version receipt",async()=>{
  const input={organizationId:"org",personId:"person",id:"original",name:"Test",criteria:{basePath:"/lokaler",rentMax:"08000.00"},expectedUpdatedAt:"2026-11-30T12:00:00"};
  const updatedAt="2026-11-30T12:01:00.123456";
  for(const receipt of [null,{id:"other",updatedAt},{id:"other",updatedAt:"invalid"}]){
    mocks.rpc.mockResolvedValueOnce({data:receipt,error:null});
    expect(await updateMySavedSearch(input)).toMatchObject({status:503});
  }
  mocks.rpc.mockImplementationOnce(async (_name:unknown,args:{p_next_id:string})=>({data:{id:args.p_next_id,updatedAt},error:null}));
  expect(await updateMySavedSearch(input)).toMatchObject({data:{id:expect.stringMatching(/^[a-f0-9]{64}$/),updatedAt}});
  expect(mocks.rpc).toHaveBeenLastCalledWith("update_my_saved_search",expect.objectContaining({p_criteria:{basePath:"/lokaler",rentMax:"8000"}}));
});

it("FAD021/162: missing or contradictory favorite RPC receipts cannot acknowledge removal",async()=>{
  for(const data of [null,undefined,"false",true]){
    mocks.rpc.mockResolvedValueOnce({data,error:null});
    await expect(setMyFavorite("listing",false)).rejects.toThrow("kunde inte bekräftas");
  }
  mocks.rpc.mockResolvedValueOnce({data:false,error:null});
  await expect(setMyFavorite("listing",false)).resolves.toBe(false);
  mocks.rpc.mockResolvedValueOnce({data:null,error:null});
  await expect(toggleMyFavorite("listing")).rejects.toThrow("kunde inte bekräftas");
});
it("FAD022/230: missing or foreign deletion receipts cannot masquerade as idempotent absence",async()=>{
  const select=vi.fn();
  const q={delete:()=>q,eq:vi.fn(()=>q),select};
  mocks.from.mockReturnValue(q);
  for(const data of [null,[{id:"foreign"}],[{id:"search"},{id:"search"}]]){
    select.mockResolvedValueOnce({data,error:null});
    await expect(deleteMySavedSearch("person","search")).rejects.toThrow("kunde inte bekräftas");
  }
  select.mockResolvedValueOnce({data:[],error:null}).mockResolvedValueOnce({data:[{id:"search"}],error:null});
  await expect(deleteMySavedSearch("person","search")).resolves.toBe(false);
  await expect(deleteMySavedSearch("person","search")).resolves.toBe(true);
  expect(q.eq).toHaveBeenCalledWith("personId","person");
});
