import { expect, it, vi } from "vitest";
import { parseApiKeyRestrictions } from "@/lib/api/key-restrictions";
import { toggleWebhookSubscription } from "@/lib/repositories/admin-operations";
import { parseWorkReport } from "@/lib/work-report";

vi.mock("server-only", () => ({}));
const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from }) }));

it("validates and deduplicates scopes and both IP address families", () => {
  expect(parseApiKeyRestrictions("contracts:read, contracts:read", "203.0.113.10, 2001:db8::1"))
    .toEqual({ scopes: ["contracts:read"], allowedIps: ["203.0.113.10", "2001:db8::1"] });
  expect(() => parseApiKeyRestrictions("contract:read")).toThrow(/behörigheter/);
  expect(() => parseApiKeyRestrictions("contracts:read", "203.0.113.999")).toThrow(/ogiltig IPv4- eller IPv6-adress/);
});

it("writes an explicit webhook state only to eligible subscriptions in the organization", async () => {
  const query = {
    update: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    neq: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValueOnce({ data: { id: "hook-1" }, error: null }).mockResolvedValueOnce({ data: null, error: null }).mockResolvedValueOnce({ data: { id: "hook-1" }, error: null }),
  };
  from.mockReturnValue(query);
  expect(await toggleWebhookSubscription("org-1", "hook-1", false)).toBe(true);
  expect(await toggleWebhookSubscription("org-1", "hook-1", false)).toBe(false);
  expect(await toggleWebhookSubscription("org-1", "hook-1", true)).toBe(true);
  expect(query.update.mock.calls.map(([values]) => values.isActive)).toEqual([false, false, true]);
  expect(query.neq.mock.calls).toEqual([["isActive", false], ["isActive", false], ["isActive", true]]);
  expect(query.is.mock.calls).toEqual(Array(3).fill(["retiredAt", null]));
  expect(query.eq.mock.calls).toEqual(Array.from({ length: 3 }, () => [
    ["organizationId", "org-1"], ["id", "hook-1"],
  ]).flat());
});

it("accepts costs with zero, whole kronor and öre and rejects unsupported precision", () => {
  const form = new FormData();
  form.set("timeReported", "1");
  for (const [raw, amount] of [["0", 0], ["123", 123], ["123.49", 123.49], ["123,49", 123.49]] as const) {
    form.set("cost", raw);
    expect(parseWorkReport(form).cost).toBe(amount);
  }
  for (const raw of ["-1", "123.499"]) {
    form.set("cost", raw);
    expect(() => parseWorkReport(form)).toThrow();
  }
});

it("preserves the complete internal work report including decimal commas", () => {
  const form = new FormData();
  form.set("timeReported", "1,25");
  form.set("cost", "123,49");
  form.set("materialsUsed", "Packning");
  form.set("notes", "Kontrollerat efter åtgärd");
  expect(parseWorkReport(form)).toEqual({
    timeReported: 1.25, cost: 123.49, materialsUsed: "Packning", notes: "Kontrollerat efter åtgärd",
  });
});
