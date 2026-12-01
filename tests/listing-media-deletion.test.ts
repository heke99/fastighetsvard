import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { removeQueuedListingMedia, retryListingMediaDeletions } from "@/lib/repositories/listing-media-deletion";

const mock = vi.hoisted(() => ({ remove: vi.fn(), exists: vi.fn(), info: vi.fn(), claim: vi.fn(), finish: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    storage: { from: () => ({ remove: mock.remove, exists: mock.exists, info: mock.info }) },
    rpc: mock.rpc,
  }),
}));
const claim = { storageKey: "org/unit/media.png", claimToken: "11111111-1111-1111-1111-111111111111", attempts: 0 };
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  mock.claim.mockResolvedValue({ data: [claim], error: null });
  mock.finish.mockResolvedValue({ data: true, error: null });
  mock.remove.mockResolvedValue({ error: null });
  mock.exists.mockResolvedValue({ data: false, error: null });
  mock.info.mockResolvedValue({ data: null, error: { status: 400, statusCode: "404" } });
  mock.rpc.mockImplementation((name, parameters) => name === "claim_listing_media_deletions" ? mock.claim(parameters) : mock.finish(parameters));
});
afterEach(() => vi.restoreAllMocks());

describe("fenced listing media deletion", () => {
  it("claims an already queued explicit removal immediately and confirms absence with the same token", async () => {
    mock.exists.mockResolvedValue({ data: false, error: { status: 404 } });
    expect(await removeQueuedListingMedia(claim.storageKey)).toBe(true);
    expect(mock.claim).toHaveBeenCalledWith({ p_limit: 1, p_storage_key: claim.storageKey });
    expect(mock.remove).toHaveBeenCalledWith([claim.storageKey]);
    expect(mock.exists).toHaveBeenCalledWith(claim.storageKey);
    expect(mock.info).not.toHaveBeenCalled();
    expect(mock.finish).toHaveBeenCalledWith({ p_storage_key: claim.storageKey, p_claim_token: claim.claimToken, p_absent: true });
  });
  it.each(["404", "NoSuchKey"])("resolves an ambiguous HEAD400 with an explicit metadata missing-object code %s", async (statusCode) => {
    mock.exists.mockResolvedValue({ data: false, error: { status: 400, statusCode: "400" } });
    mock.info.mockResolvedValue({ data: null, error: { status: 400, statusCode } });
    expect(await removeQueuedListingMedia(claim.storageKey)).toBe(true);
    expect(mock.info).toHaveBeenCalledWith(claim.storageKey);
    expect(mock.finish).toHaveBeenCalledWith({ p_storage_key: claim.storageKey, p_claim_token: claim.claimToken, p_absent: true });
  });
  it.each([
    { data: null, error: { status: 400, statusCode: "400" } },
    { data: null, error: { status: 403, statusCode: "AccessDenied" } },
    { data: null, error: { status: 500, statusCode: "500" } },
    { data: { id: "still-present" }, error: null },
  ])("retains the queue when metadata does not prove absence: %j", async (metadata) => {
    mock.exists.mockResolvedValue({ data: false, error: { status: 400, statusCode: "400" } });
    mock.info.mockResolvedValue(metadata);
    expect(await removeQueuedListingMedia(claim.storageKey)).toBe(false);
    expect(mock.finish).toHaveBeenCalledWith({ p_storage_key: claim.storageKey, p_claim_token: claim.claimToken, p_absent: false });
  });
  it("keeps the claim retryable when metadata transport fails", async () => {
    mock.exists.mockResolvedValue({ data: false, error: { status: 400, statusCode: "400" } });
    mock.info.mockRejectedValue(new Error("Metadata connection interrupted"));
    expect(await removeQueuedListingMedia(claim.storageKey)).toBe(false);
    expect(mock.finish).toHaveBeenCalledWith(expect.objectContaining({ p_absent: false, p_claim_token: claim.claimToken }));
  });
  it("retains the durable queue after Storage failure instead of deleting it", async () => {
    mock.remove.mockResolvedValue({ error: new Error("Storage unavailable") });
    expect(await removeQueuedListingMedia(claim.storageKey)).toBe(false);
    expect(mock.exists).not.toHaveBeenCalled();
    expect(mock.finish).toHaveBeenCalledWith({ p_storage_key: claim.storageKey, p_claim_token: claim.claimToken, p_absent: false });
  });
  it("never deletes bytes without a successful queue claim, including locked or unexpired stages", async () => {
    mock.claim.mockResolvedValue({ data: [], error: null });
    expect(await removeQueuedListingMedia(claim.storageKey)).toBe(false);
    expect(mock.remove).not.toHaveBeenCalled();
    expect(mock.finish).not.toHaveBeenCalled();
  });
  it("leaves claimed work retryable after a claim RPC failure or an unverified existence response", async () => {
    mock.claim.mockResolvedValueOnce({ data: null, error: { code: "database_unavailable" } });
    expect(await removeQueuedListingMedia(claim.storageKey)).toBe(false);
    expect(mock.remove).not.toHaveBeenCalled();
    mock.exists.mockResolvedValue({ data: false, error: { status: 500 } });
    expect(await removeQueuedListingMedia(claim.storageKey)).toBe(false);
    expect(mock.finish).toHaveBeenLastCalledWith(expect.objectContaining({ p_absent: false }));
  });
  it("does not report completion when its old token has been superseded", async () => {
    mock.finish.mockResolvedValue({ data: false, error: null });
    expect(await removeQueuedListingMedia(claim.storageKey)).toBe(false);
    expect(mock.finish).toHaveBeenCalledWith(expect.objectContaining({ p_claim_token: claim.claimToken }));
  });
  it("processes only atomically claimed batch rows and reports verified removals", async () => {
    const other = { storageKey: "property-photos/property/token", claimToken: "22222222-2222-2222-2222-222222222222", attempts: 2 };
    mock.claim.mockResolvedValue({ data: [claim, other], error: null });
    mock.remove.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: new Error("Storage unavailable") });
    expect(await retryListingMediaDeletions()).toEqual({ checked: 2, removed: 1 });
    expect(mock.claim).toHaveBeenCalledOnce();
    expect(mock.claim).toHaveBeenCalledWith({ p_limit: 30, p_storage_key: null });
    expect(mock.finish).toHaveBeenLastCalledWith({ p_storage_key: other.storageKey, p_claim_token: other.claimToken, p_absent: false });
  });
});

it("FAD-005: a lost acknowledgement cannot prevent later independently claimed files from being cleaned",async()=>{const other={storageKey:"other/file",claimToken:"33333333-3333-3333-3333-333333333333",attempts:0};mock.claim.mockResolvedValue({data:[claim,other],error:null});mock.finish.mockRejectedValueOnce(new Error("lost acknowledgement")).mockResolvedValueOnce({data:true,error:null});expect(await retryListingMediaDeletions()).toEqual({checked:2,removed:1});expect(mock.remove).toHaveBeenNthCalledWith(2,[other.storageKey]);expect(mock.finish).toHaveBeenLastCalledWith({p_storage_key:other.storageKey,p_claim_token:other.claimToken,p_absent:true});});

describe("cleanup receipt validation", () => {
  it.each([null, {}, [{ ...claim, storageKey: "another/object" }], [{ ...claim, claimToken: "invalid" }], [claim, claim]])("rejects malformed or contradictory targeted claims before Storage (%j)", async data => {
    mock.claim.mockResolvedValue({ data, error: null });
    expect(await removeQueuedListingMedia(claim.storageKey)).toBe(false);
    expect(mock.remove).not.toHaveBeenCalled();
    expect(mock.finish).not.toHaveBeenCalled();
  });
  it.each(["../other", "org//photo", "/org/photo", "org/./photo", "org\\photo", "org/\u0000photo"])("rejects an unsafe claimed key (%s)", async storageKey => {
    mock.claim.mockResolvedValue({ data: [{ ...claim, storageKey }], error: null });
    await expect(retryListingMediaDeletions()).rejects.toThrow("ogiltig reservation");
    expect(mock.remove).not.toHaveBeenCalled();
    expect(mock.finish).not.toHaveBeenCalled();
  });
  it("rejects the entire batch before deletion if any claim is malformed", async () => {
    mock.claim.mockResolvedValue({ data: [claim, { ...claim, storageKey: "other/photo", attempts: -1 }], error: null });
    await expect(retryListingMediaDeletions()).rejects.toThrow("ogiltig reservation");
    expect(mock.remove).not.toHaveBeenCalled();
  });
});
