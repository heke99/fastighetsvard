import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findExternalReferenceRecord: vi.fn(),
  findIntegrationPersonMatches: vi.fn(),
  getPendingSyncReview: vi.fn(),
  persistExternalInvoiceRecord: vi.fn(),
  upsertExternalReferenceRecord: vi.fn(),
  resolveSyncReviewRecord: vi.fn(),
  queueSyncReviewRecord: vi.fn(),
  findActiveContractsForPerson: vi.fn(),
  getIntegrationInvoice: vi.fn(),
  getIntegrationContract: vi.fn(),
  isIntegrationContractParty: vi.fn(),
  findContractByReference: vi.fn(),
}));
vi.mock("@/lib/repositories/integration-records", () => ({
  ...mocks,
  finishIntegrationSyncJob: vi.fn(), getIntegrationConnectionRecord: vi.fn(),
  startIntegrationSyncJob: vi.fn(),
}));
vi.mock("@/lib/repositories/integration-operations", () => ({ applyExternalPayment: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
import { matchCustomer, resolveReviewItem } from "@/lib/integrations/sync";
import type { ExternalCustomer } from "@/lib/integrations/provider";

beforeEach(() => vi.resetAllMocks());

describe("FAD-143: protected customer identity", () => {
  it("rejects a protected existing mapping instead of treating it as certain", async () => {
    mocks.findExternalReferenceRecord.mockResolvedValue({ personId: "person" });
    mocks.findIntegrationPersonMatches.mockResolvedValue([{ id:"person", protectedIdentity:true }]);
    expect(await matchCustomer("org","provider",{externalId:"customer"} as ExternalCustomer)).toMatchObject({certain:false,restricted:true,personId:null});
  });
  it("does not fall through to an alternative identity after a protected match", async () => {
    mocks.findExternalReferenceRecord.mockResolvedValue(null);
    mocks.findIntegrationPersonMatches.mockResolvedValue([{id:"person",protectedIdentity:true}]);
    expect(await matchCustomer("org","provider",{externalId:"customer",personalNumber:"190001010000",email:"fixture@example.invalid"} as ExternalCustomer)).toMatchObject({certain:false,restricted:true});
    expect(mocks.findIntegrationPersonMatches).toHaveBeenCalledTimes(1);
  });
});

describe("FAD-241: failed invoice review does not remap customers", () => {
  const payload = { externalId:"invoice",externalCustomerId:"customer",externalContractId:"unmapped-contract",status:"sent" };
  const item = { id:"review", entityType:"invoice",externalSystem:"provider",externalId:"invoice",payload };
  it("rejects a mismatched selection before any domain write", async () => {
    mocks.getPendingSyncReview.mockResolvedValue(item);
    mocks.findIntegrationPersonMatches.mockResolvedValue([{id:"selected",protectedIdentity:false}]);
    mocks.findExternalReferenceRecord.mockResolvedValue({personId:"existing"});
    await expect(resolveReviewItem("org","review",{actorUserId:"staff",personId:"selected"})).rejects.toThrow("Ingen koppling har ändrats");
    expect(mocks.upsertExternalReferenceRecord).not.toHaveBeenCalled();
    expect(mocks.persistExternalInvoiceRecord).not.toHaveBeenCalled();
    expect(mocks.resolveSyncReviewRecord).not.toHaveBeenCalled();
  });
  it("keeps a review pending when the invoice still cannot be matched", async () => {
    mocks.getPendingSyncReview.mockResolvedValue(item);
    mocks.findIntegrationPersonMatches.mockResolvedValue([{id:"selected",protectedIdentity:false}]);
    mocks.findExternalReferenceRecord.mockImplementation(async (_org,_provider,type) => type === "customer" ? {personId:"selected"} : null);
    await expect(resolveReviewItem("org","review",{actorUserId:"staff",personId:"selected"})).rejects.toThrow("Fakturan kräver fortfarande granskning");
    expect(mocks.queueSyncReviewRecord).toHaveBeenCalled();
    expect(mocks.upsertExternalReferenceRecord).not.toHaveBeenCalled();
    expect(mocks.persistExternalInvoiceRecord).not.toHaveBeenCalled();
    expect(mocks.resolveSyncReviewRecord).not.toHaveBeenCalled();
  });
});
