import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPortalMailContext, type PortalMailJob } from "@/lib/repositories/portal-mail";

const fixture = vi.hoisted(() => ({
  rows: {} as Record<string, Array<Record<string, unknown>>>,
  reads: [] as Array<{ table: string; columns: string; filters: Array<[string, string, unknown]> }>,
  failures: new Set<string>(),
  rpc: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: fixture.rpc, from: (table: string) => {
  const read = { table, columns: "", filters: [] as Array<[string, string, unknown]> };
  fixture.reads.push(read);
  const query = {
    select: (columns: string) => { read.columns = columns; return query; },
    eq: (field: string, value: unknown) => { read.filters.push([field, "eq", value]); return query; },
    not: (field: string, operator: string, value: unknown) => { read.filters.push([field, `not.${operator}`, value]); return query; },
    maybeSingle: async () => {
      if (fixture.failures.has(table)) return { data: null, error: { code: "unavailable" } };
      const data = (fixture.rows[table] ?? []).filter(row => read.filters.every(([field, op, value]) =>
        op === "eq" ? row[field] === value : row[field] !== null && row[field] !== undefined));
      return { data: data[0] ?? null, error: data.length > 1 ? { code: "multiple" } : null };
    },
  };
  return query;
} }) }));

const messageJob = (): PortalMailJob => ({ id: "job", organizationId: "org", aggregateId: "message", eventType: "portal.mail.message",
  attemptCount: 1, payload: { kind: "message_received", personId: "person" } });

beforeEach(() => {
  fixture.reads.length = 0;
  fixture.rpc.mockReset();
  fixture.failures.clear();
  fixture.rows = {
    Person: [{ id: "person", organizationId: "org", email: "person@example.invalid", gdprAnonymizedAt: null,
      optionalNotificationsEnabled: true, protectedIdentity: true, firstName: "PRIVATE_NAME" }],
    User: [{ id: "account", organizationId: "org", personId: "person", email: "person@example.invalid", isActive: true, emailVerifiedAt: "2026-11-01" }],
    Message: [{ id: "message", organizationId: "org", recipientPersonId: "person", isImportant: false, subject: "PRIVATE_SUBJECT", body: "PRIVATE_BODY" }],
  };
});
afterEach(() => vi.restoreAllMocks());

describe("portal mail recipient and source scope", () => {
  it("uses a currently verified account and returns only a generic authenticated portal link", async () => {
    const result = await getPortalMailContext(messageJob());
    expect(result).toEqual({ email: "person@example.invalid", kind: "message_received", path: "/mina-sidor/meddelanden" });
    expect(JSON.stringify(result)).not.toContain("PRIVATE");
    expect(fixture.reads.every(read => !read.columns.includes("firstName") && !read.columns.includes("body") && !read.columns.includes("subject"))).toBe(true);
    expect(fixture.reads.every(read => read.filters.some(([field, op, value]) => field === "organizationId" && op === "eq" && value === "org"))).toBe(true);
  });
  it.each([
    ["different organization", "organizationId", "other"],
    ["different recipient", "recipientPersonId", "other"],
  ])("skips a message with %s", async (_name, field, value) => {
    fixture.rows.Message[0][field] = value;
    expect(await getPortalMailContext(messageJob())).toBeNull();
    expect(fixture.reads.some(read => read.table === "User")).toBe(false);
  });
  it.each([
    ["inactive", "isActive", false], ["unverified", "emailVerifiedAt", null],
    ["wrong email", "email", "old@example.invalid"], ["foreign organization", "organizationId", "other"],
    ["wrong person", "personId", "other"],
  ])("skips an %s account", async (_name, field, value) => {
    fixture.rows.User[0][field] = value;
    expect(await getPortalMailContext(messageJob())).toBeNull();
  });
  it("rechecks the optional-notification preference while preserving important service messages", async () => {
    fixture.rows.Person[0].optionalNotificationsEnabled = false;
    expect(await getPortalMailContext(messageJob())).toBeNull();
    fixture.rows.Message[0].isImportant = true;
    expect(await getPortalMailContext(messageJob())).toMatchObject({ kind: "message_received" });
  });
  it("skips a newly protected recipient before accessing their account for staff batch mail", async () => {
    fixture.rows.Message[0].staffMessageBatchId = "batch";
    fixture.rows.Message[0].isImportant = true;
    expect(await getPortalMailContext(messageJob())).toBeNull();
    expect(fixture.reads.some(read => read.table === "User")).toBe(false);
  });
  it("rechecks staff batch scope before each attempt and skips read copies", async () => {
    fixture.rows.Person[0].protectedIdentity = false;
    fixture.rows.Message[0].staffMessageBatchId = "batch";
    fixture.rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: false });
    expect(await getPortalMailContext(messageJob())).toMatchObject({ kind: "message_received" });
    expect(fixture.rpc).toHaveBeenCalledWith("staff_mail_is_current", {
      p_org: "org", p_job: "job", p_person: "person", p_mailbox: "person@example.invalid",
    });
    expect(await getPortalMailContext(messageJob())).toBeNull();
    fixture.rows.Message[0].readAt = new Date().toISOString();
    expect(await getPortalMailContext(messageJob())).toBeNull();
    expect(fixture.rpc).toHaveBeenCalledTimes(2);
  });
  it("keeps database errors distinct from a recipient who moved out", async () => {
    fixture.rows.Person[0].protectedIdentity = false;
    fixture.rows.Message[0].staffMessageBatchId = "batch";
    fixture.rpc.mockResolvedValueOnce({ error: "unavailable" });
    await expect(getPortalMailContext(messageJob())).rejects.toThrow("portal_mail_source_unavailable");
  });
  it("skips an anonymized person", async () => {
    fixture.rows.Person[0].gdprAnonymizedAt = "2026-11-28";
    expect(await getPortalMailContext(messageJob())).toBeNull();
  });
  it("keeps a transient database error retryable rather than acknowledging a skipped recipient", async () => {
    fixture.failures.add("User");
    await expect(getPortalMailContext(messageJob())).rejects.toThrow("portal_mail_recipient_unavailable");
  });
});

describe("delayed notification content", () => {
  it.each([
    ["offer_sent", "/mina-sidor/ansokningar"], ["contract_sent", "/mina-sidor/avtal"],
    ["application_supplement_requested", "/mina-sidor/ansokningar"], ["viewing_waitlist_promoted", "/mina-sidor/visningar"],
  ] as const)("does not claim %s is still pending when no authoritative action ID exists", async (kind, path) => {
    const job = { ...messageJob(), eventType: "portal.mail.notification" as const, aggregateId: "notification", payload: { personId: "person", kind } };
    fixture.rows.Notification = [{ id: "notification", organizationId: "org", personId: "person", eventType: kind,
      relatedEntityId: null, relatedEntityType: null, title: "STALE_TITLE", body: "STALE_BODY" }];
    expect(await getPortalMailContext(job)).toEqual({ email: "person@example.invalid", kind: "notification_received", path });
    expect(fixture.reads.some(read => ["Offer", "Contract", "Application", "Viewing"].includes(read.table))).toBe(false);
  });
  it("requires matching ownership for the maintenance notification's exact source", async () => {
    const job = { ...messageJob(), eventType: "portal.mail.notification" as const, aggregateId: "notification",
      payload: { personId: "person", kind: "maintenance_reply" as const } };
    fixture.rows.Notification = [{ id: "notification", organizationId: "org", personId: "person", eventType: "maintenance_reply",
      relatedEntityType: "maintenance_request", relatedEntityId: "request" }];
    fixture.rows.MaintenanceRequest = [{ id: "request", organizationId: "org", personId: "other" }];
    expect(await getPortalMailContext(job)).toBeNull();
    fixture.rows.MaintenanceRequest[0].personId = "person";
    expect(await getPortalMailContext(job)).toMatchObject({ kind: "maintenance_reply", path: "/mina-sidor/felanmalan/request" });
  });
});

describe("viewing mail current state", () => {
  const viewingJob = (): PortalMailJob => ({ ...messageJob(), eventType: "portal.mail.viewing", aggregateId: "booking",
    payload: { kind: "viewing_booked", personId: "person", bookingStatus: "BOOKED" } });
  beforeEach(() => {
    fixture.rows.ViewingAttendee = [{ id: "booking", personId: "person", viewingId: "viewing", status: "BOOKED" }];
    fixture.rows.Viewing = [{ id: "viewing", organizationId: "org", startsAt: "2030-12-01T12:00:00" }];
  });
  it("accepts a current future booking without copying its location or notes", async () => {
    expect(await getPortalMailContext(viewingJob())).toMatchObject({ kind: "viewing_booked", path: "/mina-sidor/visningar" });
  });
  it("skips a stale booking email when the attendee cancelled before delivery", async () => {
    fixture.rows.ViewingAttendee[0].status = "CANCELLED";
    expect(await getPortalMailContext(viewingJob())).toBeNull();
  });
  it.each(["2020-01-01T12:00:00", "invalid-date"])("skips elapsed or invalid viewing time %s", async startsAt => {
    fixture.rows.Viewing[0].startsAt = startsAt;
    expect(await getPortalMailContext(viewingJob())).toBeNull();
  });
  it("rejects a viewing belonging to a different organization", async () => {
    fixture.rows.Viewing[0].organizationId = "other";
    expect(await getPortalMailContext(viewingJob())).toBeNull();
  });
});

describe("K112 · neutral offer updates", () => {
  const job = (): PortalMailJob => ({ ...messageJob(), eventType: "portal.mail.notification", aggregateId: "withdrawal",
    payload: { personId: "person", kind: "offer_withdrawn", originalJobId: "original" } });
  beforeEach(() => {
    vi.stubEnv("FADDEBO_OFFER_WITHDRAWAL_MAIL_ENABLED", "true");
    fixture.rows.Notification = [
      { id: "withdrawal", organizationId: "org", personId: "person", eventType: "offer_withdrawn",
        offerId: "offer", relatedEntityType: "application", relatedEntityId: "application" },
      { id: "notice", organizationId: "org", personId: "person", eventType: "offer_sent",
        offerId: "offer", relatedEntityType: "application", relatedEntityId: "application" },
    ];
    fixture.rows.Offer = [{ id: "offer", organizationId: "org", personId: "person", applicationId: "application", status: "WITHDRAWN" }];
    fixture.rows.OutboxEvent = [{ id: "original", organizationId: "org", aggregateId: "notice",
      eventType: "portal.mail.notification", status: "COMPLETED", payload: {
        kind: "offer_sent", personId: "person", deliveryOutcome: "sent", providerStatus: "delivered",
        providerEvents: { delivered: { id: "event" } }, offerMailbox: "4cab0ffacb89cfb48246aa60de609ebca47b0b238e379fb243c9119d7bdd8539" } }];
  });
  afterEach(() => vi.unstubAllEnvs());
  it("only sends neutral content and a link to the matching application", async () => {
    expect(await getPortalMailContext(job())).toEqual({ email: "person@example.invalid", kind: "notification_received",
      path: "/mina-sidor/ansokningar/application" });
  });
  it("blocks an already claimed original after withdrawal", async () => {
    const original: PortalMailJob = { ...job(), id: "original", aggregateId: "notice", payload: { kind: "offer_sent", personId: "person" } };
    expect(await getPortalMailContext(original)).toBeNull();
    fixture.rows.Offer[0].status = "SENT";
    fixture.rows.Offer[0].expiresAt = "2099-01-01T10:00:00Z";
    expect(await getPortalMailContext(original)).toMatchObject({ kind: "notification_received", path: "/mina-sidor/ansokningar/application" });
  });
  it.each(["accepted", "bounced", "complained", "failed"])("requires current delivery proof, excluding %s", async status => {
    (fixture.rows.OutboxEvent[0].payload as Record<string, unknown>).providerStatus = status;
    expect(await getPortalMailContext(job())).toBeNull();
  });
  it("ignores changed addresses, other offer versions and a disabled worker switch", async () => {
    fixture.rows.Person[0].email = fixture.rows.User[0].email = "new@example.invalid";
    expect(await getPortalMailContext(job())).toBeNull();
    fixture.rows.Person[0].email = fixture.rows.User[0].email = "person@example.invalid";
    fixture.rows.Notification[1].offerId = "other";
    expect(await getPortalMailContext(job())).toBeNull();
    fixture.rows.Notification[1].offerId = "offer";
    vi.stubEnv("FADDEBO_OFFER_WITHDRAWAL_MAIL_ENABLED", "false");
    expect(await getPortalMailContext(job())).toBeNull();
  });
});
