import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { withIdempotency } from "@/lib/api/helpers";
import type { ApiContext } from "@/lib/api/auth";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));
const ctx = { organizationId: "fixture-org", apiKey: { id: "fixture-key" }, requestId: "request", correlationId: "correlation" } as ApiContext;
const req = () => new NextRequest("https://example.test/api/v1/fixture", { method: "POST", headers: { "idempotency-key": "fixture-operation" } });
const claimed = { data: [{ recordId: "record", isReplay: false }], error: null };
beforeEach(() => rpc.mockReset());
describe("API receipt uncertainty", () => {
  it("never marks a completed domain write failed when receipt persistence fails", async () => {
    rpc.mockResolvedValueOnce(claimed).mockResolvedValueOnce({error:{message:"network"}}).mockResolvedValueOnce({error:null});
    const execute = vi.fn(async () => ({status:201,body:{created:true}}));
    await expect(withIdempotency(req(),ctx,"{}",execute)).rejects.toMatchObject({code:"idempotency_completion_uncertain"});
    expect(execute).toHaveBeenCalledOnce();
    expect(rpc.mock.calls.map(c=>c[0])).toEqual(["claim_idempotent_operation","complete_idempotent_operation","mark_idempotent_operation_uncertain"]);
  });
  it("rejects an uncertain claim before running any domain operation", async () => {
    rpc.mockResolvedValueOnce({error:{message:"operation_outcome_uncertain"}});
    const execute = vi.fn(async () => ({status:201,body:{}}));
    await expect(withIdempotency(req(),ctx,"{}",execute)).rejects.toMatchObject({status:409,code:"idempotency_outcome_uncertain"});
    expect(execute).not.toHaveBeenCalled();
  });
  it("retains explicit retryability for external-identity batch operations", async () => {
    rpc.mockResolvedValueOnce(claimed).mockResolvedValueOnce({error:null});
    const response = await withIdempotency(req(),ctx,"{}",async()=>({status:207,body:{failed:1},retryable:true}));
    expect(response.status).toBe(207);
    expect(rpc.mock.calls.map(c=>c[0])).toEqual(["claim_idempotent_operation","fail_idempotent_operation"]);
  });
  it("marks unknown execution failures uncertain instead of retryable", async () => {
    rpc.mockResolvedValueOnce(claimed).mockResolvedValueOnce({error:null});
    await expect(withIdempotency(req(),ctx,"{}",async()=>{throw new Error("lost connection");})).rejects.toMatchObject({code:"idempotency_completion_uncertain"});
    expect(rpc.mock.calls.map(c=>c[0])).toEqual(["claim_idempotent_operation","mark_idempotent_operation_uncertain"]);
  });
});

it("FAD-066: a lost failure receipt marks an incomplete batch uncertain instead of exposing an unclassified error",async()=>{rpc.mockResolvedValueOnce(claimed).mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce({error:null});await expect(withIdempotency(req(),ctx,"{}",async()=>({status:207,body:{failed:1},retryable:true}))).rejects.toMatchObject({code:"idempotency_completion_uncertain"});expect(rpc.mock.calls.map(c=>c[0])).toEqual(["claim_idempotent_operation","fail_idempotent_operation","mark_idempotent_operation_uncertain"]);});
