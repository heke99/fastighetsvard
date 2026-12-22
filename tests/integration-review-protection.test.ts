import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  applyExternalPayment: vi.fn(),
  findExternalReferenceRecord: vi.fn(),
  findIntegrationPersonMatches: vi.fn(),
  getSyncReviewRecord: vi.fn(),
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
vi.mock("@/lib/repositories/integration-operations", () => ({ applyExternalPayment: mocks.applyExternalPayment }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
import { matchCustomer, resolveReviewItem, restrictCustomerReviewForDisplay, upsertExternalInvoice } from "@/lib/integrations/sync";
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
    mocks.getSyncReviewRecord.mockResolvedValue(item);
    mocks.findIntegrationPersonMatches.mockResolvedValue([{id:"selected",protectedIdentity:false}]);
    mocks.findExternalReferenceRecord.mockResolvedValue({personId:"existing"});
    await expect(resolveReviewItem("org","review",{actorUserId:"staff",personId:"selected"})).rejects.toThrow("Ingen koppling har ändrats");
    expect(mocks.upsertExternalReferenceRecord).not.toHaveBeenCalled();
    expect(mocks.persistExternalInvoiceRecord).not.toHaveBeenCalled();
    expect(mocks.resolveSyncReviewRecord).not.toHaveBeenCalled();
  });
  it("keeps a review pending when the invoice still cannot be matched", async () => {
    mocks.getSyncReviewRecord.mockResolvedValue(item);
    mocks.findIntegrationPersonMatches.mockResolvedValue([{id:"selected",protectedIdentity:false}]);
    mocks.findExternalReferenceRecord.mockImplementation(async (_org,_provider,type) => type === "customer" ? {personId:"selected"} : null);
    await expect(resolveReviewItem("org","review",{actorUserId:"staff",personId:"selected"})).rejects.toThrow("Fakturan kräver fortfarande granskning");
    expect(mocks.queueSyncReviewRecord).not.toHaveBeenCalled();
    expect(mocks.upsertExternalReferenceRecord).not.toHaveBeenCalled();
    expect(mocks.persistExternalInvoiceRecord).not.toHaveBeenCalled();
    expect(mocks.resolveSyncReviewRecord).not.toHaveBeenCalled();
  });
});


describe("FAD-143: legacy customer review visibility", () => {
  const item = { entityType: "customer", externalSystem: "provider", externalId: "customer",
    payload: { externalId: "untrusted-other-id", email: "fixture@example.invalid", address: "fixture" } };
  it("uses the stored scoped mapping, not a payload-supplied external ID", async () => {
    mocks.findExternalReferenceRecord.mockResolvedValue({ personId: "person" });
    mocks.findIntegrationPersonMatches.mockResolvedValue([{ id: "person", protectedIdentity: true }]);
    await expect(restrictCustomerReviewForDisplay("org", item)).resolves.toBe(true);
    expect(mocks.findExternalReferenceRecord).toHaveBeenCalledWith("org", "provider", "customer", "customer");
    expect(mocks.findIntegrationPersonMatches).toHaveBeenCalledWith("org", "id", "person");
  });
  it("rechecks the old email when no mapping exists", async () => {
    mocks.findExternalReferenceRecord.mockResolvedValue(null);
    mocks.findIntegrationPersonMatches.mockResolvedValue([{ id: "person", protectedIdentity: true }]);
    await expect(restrictCustomerReviewForDisplay("org", item)).resolves.toBe(true);
    expect(mocks.findIntegrationPersonMatches).toHaveBeenCalledWith("org", "email", "fixture@example.invalid");
  });
  it("keeps normal unresolved customer review usable", async () => {
    mocks.findExternalReferenceRecord.mockResolvedValue(null);
    mocks.findIntegrationPersonMatches.mockResolvedValue([]);
    await expect(restrictCustomerReviewForDisplay("org", item)).resolves.toBe(false);
  });
  it("does not treat noncustomer records as customer matches", async () => {
    await expect(restrictCustomerReviewForDisplay("org", { ...item, entityType: "payment" })).resolves.toBe(false);
    expect(mocks.findExternalReferenceRecord).not.toHaveBeenCalled();
  });
  it("propagates lookup failure for the display caller to fail closed", async () => {
    mocks.findExternalReferenceRecord.mockRejectedValue(new Error("lookup failed"));
    await expect(restrictCustomerReviewForDisplay("org", item)).rejects.toThrow("lookup failed");
  });
});


describe("FAD-143: direct customer review resolution", () => {
  const item = { id: "review", entityType: "customer", externalSystem: "provider",
    externalId: "customer", payload: { email: "fixture@example.invalid" } };
  it("cannot remap a protected identity by submitting a different person", async () => {
    mocks.getSyncReviewRecord.mockResolvedValue(item);
    mocks.findExternalReferenceRecord.mockResolvedValue(null);
    mocks.findIntegrationPersonMatches.mockResolvedValue([{ id: "protected", protectedIdentity: true }]);
    await expect(resolveReviewItem("org", "review", { actorUserId: "staff", personId: "selected" }))
      .rejects.toThrow("Kunduppgifterna kan inte behandlas");
    expect(mocks.upsertExternalReferenceRecord).not.toHaveBeenCalled();
    expect(mocks.resolveSyncReviewRecord).not.toHaveBeenCalled();
  });
  it("leaves the review pending when the identity check fails", async () => {
    mocks.getSyncReviewRecord.mockResolvedValue(item);
    mocks.findExternalReferenceRecord.mockRejectedValue(new Error("lookup failed"));
    await expect(resolveReviewItem("org", "review", { actorUserId: "staff", personId: "selected" }))
      .rejects.toThrow("lookup failed");
    expect(mocks.upsertExternalReferenceRecord).not.toHaveBeenCalled();
    expect(mocks.resolveSyncReviewRecord).not.toHaveBeenCalled();
  });
  it("retains deliberate rejection without reading protected contact data", async () => {
    mocks.getSyncReviewRecord.mockResolvedValue(item);
    mocks.resolveSyncReviewRecord.mockResolvedValue({ id: "review", status: "REJECTED" });
    await expect(resolveReviewItem("org", "review", { actorUserId: "staff", reject: true }))
      .resolves.toMatchObject({ status: "REJECTED" });
    expect(mocks.findExternalReferenceRecord).not.toHaveBeenCalled();
    expect(mocks.upsertExternalReferenceRecord).not.toHaveBeenCalled();
  });
  it("keeps an ordinary, unmatched customer eligible for explicit resolution", async () => {
    mocks.getSyncReviewRecord.mockResolvedValue(item);
    mocks.findExternalReferenceRecord.mockResolvedValue(null);
    mocks.findIntegrationPersonMatches.mockImplementation(async (_org, field) =>
      field === "id" ? [{ id: "selected", protectedIdentity: false }] : []);
    mocks.resolveSyncReviewRecord.mockResolvedValue({ id: "review", status: "RESOLVED" });
    await expect(resolveReviewItem("org", "review", { actorUserId: "staff", personId: "selected" }))
      .resolves.toMatchObject({ status: "RESOLVED" });
    expect(mocks.resolveSyncReviewRecord).toHaveBeenCalledWith(expect.objectContaining({ personId: "selected", organizationId: "org" }));
    expect(mocks.upsertExternalReferenceRecord).not.toHaveBeenCalled();
  });
});

it("FAD-046: a missing payment invoice leaves the review open",async()=>{mocks.getSyncReviewRecord.mockResolvedValue({id:"review",entityType:"payment",externalSystem:"provider",externalId:"payment",payload:{externalId:"payment",externalInvoiceId:"missing",amount:100,paidAt:"2026-11-30T00:00:00Z",currency:"SEK"}});mocks.resolveSyncReviewRecord.mockRejectedValue(new Error("Betalningen kräver fortfarande granskning."));await expect(resolveReviewItem("org","review",{actorUserId:"staff"})).rejects.toThrow("Betalningen kräver fortfarande granskning");expect(mocks.applyExternalPayment).not.toHaveBeenCalled();});

it("FAD-199: existing invoice with a changed external customer is reviewed without altering any money or contract",async()=>{mocks.findExternalReferenceRecord.mockImplementation(async(_org,_provider,type)=>type==="invoice"?{invoiceId:"invoice-local"}:type==="customer"?{personId:"other"}:null);mocks.getIntegrationInvoice.mockResolvedValue({id:"invoice-local",personId:"original",contractId:"contract",unitId:"unit",currency:"SEK"});const invoice={externalId:"invoice",invoiceNumber:"100",externalCustomerId:"customer",invoiceDate:"2026-11-30",dueDate:"2026-12-30",totalAmount:123,status:"sent" as const};await expect(upsertExternalInvoice("org","provider",invoice)).resolves.toBe("review");expect(mocks.queueSyncReviewRecord).toHaveBeenCalledWith(expect.objectContaining({entityType:"invoice",reason:expect.stringContaining("externa kund har ändrats")}));expect(mocks.persistExternalInvoiceRecord).not.toHaveBeenCalled();});

it("FAD-205: an existing credit note cannot silently change its original invoice",async()=>{
 mocks.findExternalReferenceRecord.mockImplementation(async(_org,_system,type)=>type==="credit_note"?{invoiceId:"credit-local"}:type==="customer"?{personId:"person"}:type==="invoice"?{invoiceId:"different-origin"}:null);
 mocks.getIntegrationInvoice.mockResolvedValue({id:"credit-local",personId:"person",contractId:null,unitId:null,currency:"SEK",creditsInvoiceId:"saved-origin",isCreditNote:true});
 const inv={externalId:"credit",invoiceNumber:"100",externalCustomerId:"customer",invoiceDate:"2026-11-30",dueDate:"2026-12-30",totalAmount:-123,status:"sent" as const,isCreditNote:true,creditsExternalInvoiceId:"different"};
 expect(await upsertExternalInvoice("org","provider",inv)).toBe("review");
 expect(mocks.persistExternalInvoiceRecord).not.toHaveBeenCalled();
 expect(mocks.queueSyncReviewRecord).toHaveBeenCalledWith(expect.objectContaining({reason:expect.stringContaining("ursprungsfaktura har ändrats")}));
});
it("FAD-198: a fallback invoice match is scoped to its billing period and never chooses between two eligible contracts",async()=>{
 mocks.findExternalReferenceRecord.mockImplementation(async(_org,_system,type)=>type==="customer"?{personId:"person"}:null);
 mocks.findActiveContractsForPerson.mockResolvedValue([{id:"first"},{id:"second"}]);
 mocks.persistExternalInvoiceRecord.mockResolvedValue({status:"created"});
 const inv={externalId:"invoice",invoiceNumber:"100",externalCustomerId:"customer",invoiceDate:"2026-11-30",dueDate:"2026-12-30",periodStart:"2026-12-01",totalAmount:123,status:"sent" as const};
 expect(await upsertExternalInvoice("org","provider",inv)).toBe("created");
 expect(mocks.findActiveContractsForPerson).toHaveBeenCalledWith("org","person","2026-12-01");
 expect(mocks.persistExternalInvoiceRecord).toHaveBeenCalledWith(expect.objectContaining({contractId:null,unitId:null}));
});

it("rejects a decision from an earlier version of the review screen", async () => {
  mocks.getSyncReviewRecord.mockResolvedValue({ id: "review", entityType: "payment", status: "PENDING", updatedAt: "current" });
  await expect(resolveReviewItem("org", "review", { actorUserId: "staff", expectedUpdatedAt: "older" }))
    .rejects.toThrow("Granskningsposten har ändrats");
  expect(mocks.resolveSyncReviewRecord).not.toHaveBeenCalled();
});


it("passes the displayed review version to the transactional commit", async () => {
  const updatedAt = "2026-12-01T10:00:00.123";
  mocks.getSyncReviewRecord.mockResolvedValue({ id: "review", entityType: "payment", status: "PENDING", updatedAt });
  mocks.resolveSyncReviewRecord.mockResolvedValue({ id: "review", status: "RESOLVED" });
  await resolveReviewItem("org", "review", { actorUserId: "staff", expectedUpdatedAt: updatedAt });
  expect(mocks.resolveSyncReviewRecord).toHaveBeenCalledWith(expect.objectContaining({ expectedUpdatedAt: updatedAt }));
});

it("K122 routes even a unique mailbox match to review without binding the provider identity", async () => {
  const { syncCustomerRecord } = await import("@/lib/integrations/sync");
  mocks.findExternalReferenceRecord.mockResolvedValue(null);
  mocks.findIntegrationPersonMatches.mockResolvedValue([{ id: "owner", protectedIdentity: false }]);
  const customer = { externalId: "unrelated", name: "Synthetic", email: "shared@example.invalid" };
  expect(await syncCustomerRecord("org", "mock", customer, "job")).toBe("review");
  expect(mocks.upsertExternalReferenceRecord).not.toHaveBeenCalled();
  expect(mocks.queueSyncReviewRecord).toHaveBeenCalledWith(expect.objectContaining({
    organizationId: "org", externalSystem: "mock", externalId: "unrelated", entityType: "customer",
  }));
});
