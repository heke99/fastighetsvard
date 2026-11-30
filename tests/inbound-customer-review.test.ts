import { beforeEach, expect, it, vi } from "vitest";
import { applyInboundCustomerEvent, applyInboundContractReference } from "@/lib/repositories/inbound-webhook-records";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  findContractByReference: vi.fn(),
  bindExternalContractReference: vi.fn(),
  findExternalReferenceRecord: vi.fn(),
  queueSyncReviewRecord: vi.fn(),
  refreshMappedCustomerReference: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: mocks.from }) }));
vi.mock("@/lib/repositories/integration-records", () => ({
  findContractByReference: mocks.findContractByReference,
  bindExternalContractReference: mocks.bindExternalContractReference,
  findExternalReferenceRecord: mocks.findExternalReferenceRecord,
  queueSyncReviewRecord: mocks.queueSyncReviewRecord,
  refreshMappedCustomerReference: mocks.refreshMappedCustomerReference,
}));

beforeEach(() => {vi.resetAllMocks();mocks.refreshMappedCustomerReference.mockResolvedValue(true);});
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
  expect(mocks.refreshMappedCustomerReference).toHaveBeenCalledTimes(data ? 1 : 0);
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
  expect(mocks.refreshMappedCustomerReference).not.toHaveBeenCalled();
});

it("FAD-197: unknown or contradictory contract references enter review, never a new mapping",async()=>{
 const input={organizationId:"org",provider:"provider",externalContractId:"ext",contractNumber:"C-42"};
 mocks.findContractByReference.mockResolvedValueOnce({contract:null,ambiguous:false}).mockResolvedValueOnce({contract:{id:"local"},ambiguous:false}).mockResolvedValueOnce({contract:{id:"local"},ambiguous:false});
 mocks.bindExternalContractReference.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
 expect(await applyInboundContractReference(input)).toBe(false);
 expect(mocks.bindExternalContractReference).not.toHaveBeenCalled();
 expect(await applyInboundContractReference(input)).toBe(false);
 expect(mocks.queueSyncReviewRecord).toHaveBeenLastCalledWith(expect.objectContaining({organizationId:"org",externalId:"ext",reason:expect.stringContaining("redan bundet")}));
 expect(await applyInboundContractReference(input)).toBe(true);
 expect(mocks.queueSyncReviewRecord).toHaveBeenCalledTimes(2);
});
it("FAD-208: a changed reference is not reported as successfully synced",async()=>{
 mocks.findExternalReferenceRecord.mockResolvedValue({personId:"person"});
 mocks.from.mockReturnValue({update:vi.fn().mockReturnThis(),select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),maybeSingle:vi.fn().mockResolvedValue({data:{id:"person"},error:null})});
 mocks.refreshMappedCustomerReference.mockResolvedValue(false);
 expect(await applyInboundCustomerEvent(input)).toBe("review");
 expect(mocks.queueSyncReviewRecord).toHaveBeenCalledWith(expect.objectContaining({payload:{},reason:expect.stringContaining("ändrades")}));
});
