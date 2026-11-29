import { beforeEach, expect, it, vi } from "vitest";
import { applyInboundCustomerEvent } from "@/lib/repositories/inbound-webhook-records";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  findExternalReferenceRecord: vi.fn(),
  queueSyncReviewRecord: vi.fn(),
  upsertExternalReferenceRecord: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: mocks.from }) }));
vi.mock("@/lib/repositories/integration-records", () => ({
  findExternalReferenceRecord: mocks.findExternalReferenceRecord,
  queueSyncReviewRecord: mocks.queueSyncReviewRecord,
  upsertExternalReferenceRecord: mocks.upsertExternalReferenceRecord,
}));

beforeEach(() => vi.resetAllMocks());
const input = { organizationId: "org", provider: "provider", externalId: "external", data: { phone: "123", address: "Exempelväg 1" } };

it("queues an unknown customer without writing to Person", async () => {
  mocks.findExternalReferenceRecord.mockResolvedValue(null);
  await expect(applyInboundCustomerEvent(input)).resolves.toBe("review");
  expect(mocks.queueSyncReviewRecord).toHaveBeenCalledWith(expect.objectContaining({ organizationId: "org", payload: input.data }));
  expect(mocks.from).not.toHaveBeenCalled();
});

it.each([null, { id: "person" }])("requires a database acknowledgement before marking a contact change synced (%j)", async (data) => {
  mocks.findExternalReferenceRecord.mockResolvedValue({ personId: "person" });
  const query = {
    update: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data, error: null }),
  };
  mocks.from.mockReturnValue(query);

  await expect(applyInboundCustomerEvent(input)).resolves.toBe(data ? "updated" : "review");
  expect(query.update).toHaveBeenCalledWith(input.data);
  expect(query.eq).toHaveBeenCalledWith("organizationId", "org");
  expect(query.eq).toHaveBeenCalledWith("id", "person");
  expect(query.eq).toHaveBeenCalledWith("protectedIdentity", false);
  expect(mocks.upsertExternalReferenceRecord).toHaveBeenCalledTimes(data ? 1 : 0);
  expect(mocks.queueSyncReviewRecord).toHaveBeenCalledTimes(data ? 0 : 1);
  if (!data) expect(mocks.queueSyncReviewRecord).toHaveBeenCalledWith(expect.objectContaining({ payload: {} }));
});

it("checks linked customer eligibility even for an event without contact changes", async () => {
  mocks.findExternalReferenceRecord.mockResolvedValue({ personId: "person" });
  const query = {
    update: vi.fn(),
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
  };
  mocks.from.mockReturnValue(query);

  await expect(applyInboundCustomerEvent({ ...input, data: {} })).resolves.toBe("review");
  expect(query.update).not.toHaveBeenCalled();
  expect(query.eq).toHaveBeenCalledWith("protectedIdentity", false);
  expect(mocks.upsertExternalReferenceRecord).not.toHaveBeenCalled();
});
