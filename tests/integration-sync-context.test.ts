import { beforeEach, expect, it, vi } from "vitest";
import { hasSyncWork, syncCommand, withSyncWork } from "@/lib/integrations/sync-work";
import { persistExternalInvoiceRecord } from "@/lib/repositories/integration-records";
import { audit } from "@/lib/audit";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => mocks }));
beforeEach(() => { vi.resetAllMocks(); mocks.rpc.mockResolvedValue({ data: { status: "created", invoiceId: "invoice" }, error: null }); });

it("keeps concurrent job claims isolated and restores the ordinary caller context", async () => {
  const first = { jobId: "job-a", claimToken: "claim-a", itemId: "item-a" };
  const second = { jobId: "job-b", claimToken: "claim-b", itemId: "item-b" };
  await Promise.all([first, second].map(scope => withSyncWork(scope, async () => {
    await Promise.resolve();
    expect(hasSyncWork()).toBe(true);
    await syncCommand("apply_payment", "same-external-id", { p_organization_id: scope.jobId });
  })));
  expect(mocks.rpc.mock.calls.map(([, args]) => [args.p_job_id, args.p_claim_token, args.p_item_id, args.p_args.p_organization_id])).toEqual([
    ["job-a", "claim-a", "item-a", "job-a"], ["job-b", "claim-b", "item-b", "job-b"],
  ]);
  expect(hasSyncWork()).toBe(false);
  await expect(syncCommand("audit", "key", {})).rejects.toThrow("context_missing");
});

it("routes the canonical invoice command through one atomic receipt only inside a worker", async () => {
  const invoice = { organizationId: "org", externalSystem: "mock", entityType: "invoice", externalId: "external-invoice", personId: "person", status: "SENT" as const, invoice: { totalAmount: 100 } };
  await persistExternalInvoiceRecord(invoice);
  expect(mocks.rpc.mock.calls[0][0]).toBe("persist_external_invoice");
  await withSyncWork({ jobId: "job", claimToken: "claim", itemId: "item" }, () => persistExternalInvoiceRecord(invoice));
  expect(mocks.rpc.mock.calls[1]).toEqual(["execute_integration_sync_command", expect.objectContaining({
    p_job_id: "job", p_claim_token: "claim", p_item_id: "item", p_operation: "persist_invoice",
    p_args: expect.objectContaining({ p_organization_id: "org", p_external_id: "external-invoice", p_person_id: "person" }),
  })]);
});

it("redacts audit secrets before they enter a durable command receipt", async () => {
  await withSyncWork({ jobId: "job", claimToken: "claim", itemId: "item" }, () => audit({ organizationId: "org",
    action: "invoice_status_conflict", entityType: "invoice", entityId: "invoice", after: { personalNumber: "private", nested: { secret: "private" }, status: "SENT" } }));
  expect(mocks.from).not.toHaveBeenCalled();
  expect(mocks.rpc.mock.calls[0][1]).toMatchObject({ p_operation: "audit", p_args: { after: { personalNumber: "[REDACTED]", nested: { secret: "[REDACTED]" }, status: "SENT" } } });
});
