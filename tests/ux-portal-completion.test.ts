import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  currentUser: vi.fn(), serverFrom: vi.fn(), adminFrom: vi.fn(), rpc: vi.fn(), serverClient: vi.fn(),
  markRead: vi.fn(), revalidate: vi.fn(), applicationStatus: vi.fn(), offer: vi.fn(),
  signingSource: vi.fn(), requestCode: vi.fn(), verifyCode: vi.fn(), terminate: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.currentUser, getClientIp: async () => "127.0.0.1" }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: mocks.serverClient }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: mocks.adminFrom }) }));
vi.mock("@/lib/repositories/portal-records", () => ({ MESSAGE_PAGE_SIZE: 50, markMyMessagesAndNotificationsRead: mocks.markRead }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "test" }) }));
vi.mock("@/app/admin/actions", () => ({ changeApplicationStatusAction: mocks.applicationStatus, sendOfferAction: mocks.offer }));
vi.mock("@/lib/repositories/contract-signing-source", () => ({ getCurrentSigningSource: mocks.signingSource }));
vi.mock("@/lib/services/contracts", () => ({ requestContractSigningCode: mocks.requestCode, verifyContractSigningCode: mocks.verifyCode, requestTermination: mocks.terminate }));

import { getMyInboxItem, listMyInboxPage } from "@/lib/repositories/portal-inbox";
import { listMyDocumentPage } from "@/lib/repositories/portal-document-catalog";
import { markDisplayedInboxItemsRead } from "@/app/(portal)/mina-sidor/meddelanden/actions";
import { changeApplicationStatusFormAction, sendApplicationOfferFormAction } from "@/app/admin/ansokningar/actions";
import { signContractAction, terminateContractAction } from "@/app/(portal)/mina-sidor/avtal/[id]/actions";

const actor = { id: "user", personId: "person", organizationId: "org", email: "test@example.invalid" };
function form(values: Record<string, string>) {
  const result = new FormData();
  for (const [key, value] of Object.entries(values)) result.set(key, value);
  return result;
}
function query(result: { data: unknown; error: { code: string } | null; count?: number | null }) {
  const builder = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(), range: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockReturnThis(),
    then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve),
  };
  return builder;
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.currentUser.mockResolvedValue(actor);
  mocks.serverClient.mockResolvedValue({ from: mocks.serverFrom, rpc: mocks.rpc });
  mocks.signingSource.mockResolvedValue({ documentHash: "current-hash", canSign: true });
});

describe("focused inbox navigation", () => {
  it("does not query either client without a current person", async () => {
    mocks.currentUser.mockResolvedValue(null);
    expect(await listMyInboxPage("message", 1, false)).toEqual({ items: [], total: 0 });
    expect(await getMyInboxItem("message", "id")).toBeNull();
    expect(mocks.serverClient).not.toHaveBeenCalled();
    expect(mocks.adminFrom).not.toHaveBeenCalled();
  });
  it("uses the canonical actor-scoped inbox query with unread filtering and a bounded page", async () => {
    mocks.rpc.mockResolvedValue({ data: { items: [{ id: "older" }], total: 103 }, error: null });
    expect(await listMyInboxPage("message", 3, true)).toEqual({ items: [{ id: "older" }], total: 103 });
    expect(mocks.rpc).toHaveBeenCalledWith("current_person_inbox_page", {
      p_kind: "message", p_offset: 100, p_limit: 50, p_unread: true, p_search: null,
      p_entity_type: null, p_entity_id: null, p_important_only: false,
    });
    // Ownership and filtering-before-count are exercised against PostgreSQL in
    // verify_uiux_portal_completion.sql; neither is accepted from a caller here.
    expect(mocks.serverFrom).not.toHaveBeenCalled();
    expect(mocks.markRead).not.toHaveBeenCalled();
  });
  it("uses the notification branch and bounded first page for malformed paging", async () => {
    mocks.rpc.mockResolvedValue({ data: { items: [], total: 0 }, error: null });
    await listMyInboxPage("notification", Infinity, false);
    expect(mocks.rpc).toHaveBeenCalledWith("current_person_inbox_page", expect.objectContaining({ p_kind: "notification", p_offset: 0, p_limit: 50, p_unread: false }));
  });
  it("keeps last-page navigation possible after the unread count shrinks", async () => {
    mocks.rpc.mockResolvedValue({ data: { items: [], total: 8 }, error: null });
    expect(await listMyInboxPage("message", 4, true)).toEqual({ items: [], total: 8 });
  });
  it("passes literal search and case filters to SQL before pagination and surfaces failures", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { items: [], total: 0 }, error: null });
    await listMyInboxPage("message", 2, false, { search: "  %_,()  ", entityType: "contract", entityId: "contract", importantOnly: true });
    expect(mocks.rpc).toHaveBeenCalledWith("current_person_inbox_page", expect.objectContaining({ p_search: "%_,()", p_entity_type: "contract", p_entity_id: "contract", p_important_only: true, p_offset: 50 }));
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
    await expect(listMyInboxPage("message", 1, false)).rejects.toThrow("42501");
  });
  it("never looks up a sender for an inaccessible message", async () => {
    const q = query({ data: null, error: null });
    mocks.serverFrom.mockReturnValue(q);
    expect(await getMyInboxItem("message", "someone-elses-message")).toBeNull();
    expect(q.eq.mock.calls).toEqual([["organizationId", "org"], ["recipientPersonId", "person"], ["id", "someone-elses-message"]]);
    expect(mocks.adminFrom).not.toHaveBeenCalled();
  });
  it("redacts a protected sender and scopes the server-only lookup to the recipient organization", async () => {
    mocks.serverFrom.mockReturnValue(query({ data: { id: "message", senderPersonId: "sender", body: "Text" }, error: null }));
    const sender = query({ data: { firstName: "Hidden", lastName: "Name", protectedIdentity: true }, error: null });
    mocks.adminFrom.mockReturnValue(sender);
    expect(await getMyInboxItem("message", "message")).toMatchObject({ senderName: "Skyddad person" });
    expect(sender.eq.mock.calls).toEqual([["organizationId", "org"], ["id", "sender"]]);
  });
  it("marks only the opened IDs for the authenticated person and revalidates the inbox", async () => {
    await markDisplayedInboxItemsRead(["opened"], []);
    expect(mocks.markRead).toHaveBeenCalledWith("person", ["opened"], []);
    expect(mocks.revalidate).toHaveBeenCalledWith("/mina-sidor/meddelanden");
  });
  it("does not report success after an expired session or malformed read request", async () => {
    mocks.currentUser.mockResolvedValue(null);
    await expect(markDisplayedInboxItemsRead(["id"], [])).rejects.toThrow("Logga in");
    mocks.currentUser.mockResolvedValue(actor);
    await expect(markDisplayedInboxItemsRead(Array(51).fill("id"), [])).rejects.toThrow();
    expect(mocks.markRead).not.toHaveBeenCalled();
  });
});

describe("canonical document paging", () => {
  it("requests a filtered page beyond the old cap without sending person or organization IDs", async () => {
    mocks.rpc.mockResolvedValue({ data: { items: [{ id: "doc-230" }], total: 230 }, error: null });
    expect(await listMyDocumentPage(5, "FLOORPLAN", "  Fil 230  ")).toEqual({ items: [{ id: "doc-230" }], total: 230 });
    expect(mocks.rpc).toHaveBeenCalledWith("current_person_document_catalog_page", { p_offset: 200, p_limit: 50, p_type: "FLOORPLAN", p_search: "Fil 230" });
  });
  it("normalizes unknown types, excessive paging and search length", async () => {
    mocks.rpc.mockResolvedValue({ data: { items: [], total: 0 }, error: null });
    await listMyDocumentPage(100_001, "__proto__", "x".repeat(300));
    expect(mocks.rpc).toHaveBeenCalledWith("current_person_document_catalog_page", { p_offset: 0, p_limit: 50, p_type: null, p_search: "x".repeat(120) });
  });
  it("surfaces a database failure instead of an empty catalog", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
    await expect(listMyDocumentPage(1)).rejects.toThrow("42501");
  });
});

describe("application action feedback", () => {
  it("requires explicit confirmation for terminal decisions before invoking canonical mutation", async () => {
    expect(await changeApplicationStatusFormAction({ status: "idle" }, form({ toStatus: "CLOSED" }))).toMatchObject({ status: "error" });
    expect(mocks.applicationStatus).not.toHaveBeenCalled();
  });
  it("preserves the optimistic status and catches canonical permission/conflict failures", async () => {
    const submitted = form({ applicationId: "application", expectedStatus: "UNDER_REVIEW", toStatus: "QUALIFIED" });
    mocks.applicationStatus.mockRejectedValue(new Error("Ansökan har ändrats. Ladda om."));
    expect(await changeApplicationStatusFormAction({ status: "idle" }, submitted)).toEqual({ status: "error", message: "Ansökan har ändrats. Ladda om." });
    expect(mocks.applicationStatus).toHaveBeenCalledWith(submitted);
  });
  it("offers need a deliberate confirmation and retain authoritative failure state", async () => {
    expect(await sendApplicationOfferFormAction({ status: "idle" }, form({ applicationId: "application" }))).toMatchObject({ status: "error" });
    expect(mocks.offer).not.toHaveBeenCalled();
    mocks.offer.mockResolvedValue({ status: "error", message: "Behörighet saknas." });
    expect(await sendApplicationOfferFormAction({ status: "idle" }, form({ confirm: "yes" }))).toEqual({ status: "error", message: "Behörighet saknas." });
  });
});

describe("signing and notice recovery", () => {
  const signing = { contractId: "contract", documentHash: "current-hash", operation: "request_code" };
  it("retains the challenge identity through session expiry without reading or mutating signing state", async () => {
    mocks.currentUser.mockResolvedValue(null);
    const prior = { status: "code_sent" as const, challengeId: "delivered-challenge", maskedDestination: "t••@example.invalid", expiresAt: "2026-11-28T23:30:00Z", retryAt: "2026-11-28T23:32:00Z" };
    expect(await signContractAction(prior, form({ ...signing, operation: "verify_code", code: "123456", confirm: "1" })))
      .toEqual({ ...prior, status: "error", message: "Inloggning krävs." });
    // An unchanged challengeId prevents the client's new-challenge effect from
    // discarding its controlled code and consent while the user logs in again.
    expect(mocks.signingSource).not.toHaveBeenCalled();
    expect(mocks.verifyCode).not.toHaveBeenCalled();
    expect(mocks.requestCode).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
  it.each([
    ["2026-11-28T22:10:00Z", "2026-11-28T22:10:00.000Z"],
    ["2026-11-28T22:10:00", "2026-11-28T22:10:00.000Z"],
    ["2026-11-28 22:10:00.319", "2026-11-28T22:10:00.319Z"],
    ["2026-07-10T19:10:00+02:00", "2026-07-10T17:10:00.000Z"],
  ])("sends the authoritative expiry %s to the client as an explicit instant", async (expiresAt, expected) => {
    mocks.requestCode.mockResolvedValue({ challengeId: "challenge", maskedDestination: "t••@example.invalid", expiresAt });
    expect(await signContractAction({ status: "idle" }, form(signing))).toMatchObject({ status: "code_sent", expiresAt: expected, challengeId: "challenge" });
    expect(mocks.verifyCode).not.toHaveBeenCalled();
  });
  it("requires a fresh document read when the bound version changed", async () => {
    mocks.signingSource.mockResolvedValue({ documentHash: "changed-hash", canSign: true });
    expect(await signContractAction({ status: "idle" }, form(signing))).toMatchObject({ status: "error", requiresReload: true });
    expect(mocks.requestCode).not.toHaveBeenCalled();
  });
  it("does not verify without consent and preserves the pending challenge for retry", async () => {
    const prior = { status: "code_sent" as const, challengeId: "challenge", expiresAt: "2026-11-28T22:10:00Z" };
    expect(await signContractAction(prior, form({ ...signing, operation: "verify_code", code: "123456" }))).toMatchObject({ status: "error", challengeId: "challenge", expiresAt: prior.expiresAt });
    expect(mocks.verifyCode).not.toHaveBeenCalled();
  });
  it("retains retry context when the server rejects an expired or incorrect OTP", async () => {
    mocks.verifyCode.mockRejectedValue(new Error("Koden är ogiltig eller har gått ut."));
    expect(await signContractAction({ status: "code_sent", challengeId: "challenge" }, form({ ...signing, operation: "verify_code", code: "123456", confirm: "1" }))).toMatchObject({ status: "error", challengeId: "challenge" });
  });
  it("revalidates contract overview after a successful signature", async () => {
    expect(await signContractAction({ status: "code_sent", challengeId: "challenge" }, form({ ...signing, operation: "verify_code", code: "123456", confirm: "1" }))).toMatchObject({ status: "success" });
    expect(mocks.revalidate).toHaveBeenCalledWith("/mina-sidor/avtal");
  });
  it("rejects rollover dates instead of registering a different move-out day", async () => {
    const data = form({ contractId: "contract", idempotencyKey: "12345678-1234-1234-1234-123456789abc", moveOutDate: "2027-02-30", confirm: "1" });
    expect(await terminateContractAction({ status: "idle" }, data)).toMatchObject({ status: "error", message: "Ogiltigt utflyttningsdatum." });
    expect(mocks.terminate).not.toHaveBeenCalled();
  });
  it("keeps a valid notice tied to the current person and idempotency key", async () => {
    const data = form({ contractId: "contract", idempotencyKey: "12345678-1234-1234-1234-123456789abc", moveOutDate: "2027-02-28", confirm: "1", reason: "  Flytt  " });
    expect(await terminateContractAction({ status: "idle" }, data)).toMatchObject({ status: "success" });
    expect(mocks.terminate).toHaveBeenCalledWith("org", "contract", "person", new Date("2027-02-28"), expect.objectContaining({ reason: "Flytt", idempotencyKey: "12345678-1234-1234-1234-123456789abc" }));
  });
});
