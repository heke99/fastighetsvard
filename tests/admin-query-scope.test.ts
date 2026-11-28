import { expect, it, vi } from "vitest";
import { listAdminWebhooks } from "@/lib/repositories/admin-records";
import { findContractByReference } from "@/lib/repositories/integration-records";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from }) }));

it("reads 500 webhook subscription counts in pages without querying each subscription", async () => {
  from.mockReset();
  const subscriptions = Array.from({ length: 500 }, (_, i) => ({ id: String(i), deliveryCount: [{ count: i % 4 }] }));
  from.mockImplementation((table: string) => ({
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    range: vi.fn(async (start: number, end: number) => table === "WebhookSubscription"
      ? { data: subscriptions.slice(start, end + 1), count: 500 }
      : { data: [], count: 0 }),
  }));
  for (let page = 1; page <= 10; page++) {
    const result = await listAdminWebhooks("org", { subscriptions: page, deliveries: 1, inbound: 1 });
    expect(result.totals.subscriptions).toBe(500);
    expect(result.subscriptions.map((row) => row._count.deliveries))
      .toEqual(subscriptions.slice((page - 1) * 50, page * 50).map((row) => row.deliveryCount[0].count));
  }
  expect(from).toHaveBeenCalledTimes(30);
});

it("deduplicates an exact contract match but rejects different matches across reference fields", async () => {
  const first = { id: "contract-1", unitId: "unit-1" };
  const second = { id: "contract-2", unitId: "unit-2" };
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValueOnce({ data: [first] }).mockResolvedValueOnce({ data: [first] })
      .mockResolvedValueOnce({ data: [first] }).mockResolvedValueOnce({ data: [second] }),
  };
  from.mockReturnValue(query);
  expect(await findContractByReference("org", "123")).toEqual({ contract: first, ambiguous: false });
  expect(await findContractByReference("org", "123")).toEqual({ contract: null, ambiguous: true });
  expect(query.eq).toHaveBeenCalledWith("organizationId", "org");
});
