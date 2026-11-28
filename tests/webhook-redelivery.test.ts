import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetWebhookDelivery } from "@/lib/repositories/webhook-records";
import { redeliver } from "@/lib/services/webhooks";

const mocks = vi.hoisted(() => ({ from: vi.fn(), audit: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: mocks.from }),
}));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));

const delivery = {
  id: "delivery-1",
  organizationId: "org-1",
  subscriptionId: "subscription-1",
  status: "FAILED",
  attempts: 2,
  deliveredAt: null as string | null,
  lastStatusCode: 503,
};

let row: typeof delivery;
let beforeUpdate: (() => void) | undefined;

beforeEach(() => {
  row = { ...delivery };
  beforeUpdate = undefined;
  vi.resetAllMocks();
  mocks.from.mockImplementation((table: string) => {
    const filters: Array<[string, unknown]> = [];
    let patch: Record<string, unknown> | undefined;
    const query = {
      select: () => query,
      update: (values: Record<string, unknown>) => {
        patch = values;
        return query;
      },
      eq: (field: string, value: unknown) => {
        filters.push([field, value]);
        return query;
      },
      is: (field: string, value: null) => query.eq(field, value),
      maybeSingle: async () => {
        if (table === "WebhookSubscription") {
          return { data: { id: "subscription-1", isActive: true }, error: null };
        }
        if (patch) beforeUpdate?.();
        if (filters.some(([field, value]) => Reflect.get(row, field) !== value)) {
          return { data: null, error: null };
        }
        if (patch) Object.assign(row, patch);
        return { data: { ...row }, error: null };
      },
    };
    return query;
  });
});

describe("manual webhook redelivery", () => {
  it("keeps the successful delivery evidence when delivery completes before the reset", async () => {
    const succeededAt = "2026-11-28T12:30:00.000Z";
    beforeUpdate = () => Object.assign(row, {
      status: "DELIVERED", attempts: 3, deliveredAt: succeededAt, lastStatusCode: 204,
    });

    expect(await redeliver("org-1", row.id, "admin-1")).toBe(false);
    expect(row).toMatchObject({
      status: "DELIVERED", attempts: 3, deliveredAt: succeededAt, lastStatusCode: 204,
    });
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("does not reset historical success evidence or a different organization's row", async () => {
    expect(await resetWebhookDelivery("org-2", row.id, "FAILED", 2)).toBeNull();
    expect(await redeliver("org-2", row.id, "admin-2")).toBe(false);
    expect(row).toEqual(delivery);

    row.deliveredAt = "2026-11-28T12:30:00.000Z";
    expect(await redeliver("org-1", row.id, "admin-1")).toBe(false);
    expect(row).toEqual({ ...delivery, deliveredAt: "2026-11-28T12:30:00.000Z" });
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it.each(["FAILED", "DEAD_LETTER"])("queues %s for the worker and audits once", async status => {
    row.status = status;
    expect(await redeliver("org-1", row.id, "admin-1")).toBe(true);
    expect(await redeliver("org-1", row.id, "admin-1")).toBe(false);
    expect(row).toMatchObject({ status: "PENDING", attempts: 0, deliveredAt: null });
    expect(mocks.audit).toHaveBeenCalledExactlyOnceWith({
      organizationId: "org-1",
      userId: "admin-1",
      action: "webhook_redelivery",
      entityType: "webhook_delivery",
      entityId: row.id,
    });
  });
});
