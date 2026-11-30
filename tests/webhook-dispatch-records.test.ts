import { expect, it, vi } from "vitest";
import { dispatchWebhookEventRecords } from "@/lib/repositories/webhook-records";
import { createAdminClient } from "@/lib/supabase/admin";

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

it.each([false, true])("reads every subscription before queueing deliveries (later failure: %s)", async laterFailure => {
  const upsert = vi.fn(async () => ({ error: null }));
  const select = vi.fn(() => {
    let cursor = "";
    const query = {
      eq: vi.fn(() => query),
      is: vi.fn(() => query),
      contains: vi.fn(() => query),
      order: () => query,
      limit: () => query,
      gt: (_field: string, value: string) => { cursor = value; return query; },
      then: (resolve: (value: unknown) => void) => resolve(
        laterFailure && cursor === "a"
          ? { data: null, error: { code: "test_error" } }
          : { data: ["a", "b"].filter(id => id > cursor).slice(0, 1).map(id => ({ id })), error: null },
      ),
    };
    return query;
  });
  vi.mocked(createAdminClient).mockReturnValue({
    from: (table: string) => table === "WebhookSubscription" ? { select } : { upsert },
  } as unknown as ReturnType<typeof createAdminClient>);

  const pending = dispatchWebhookEventRecords({
    organizationId: "org", eventId: "event", eventType: "maintenance_request.created", payload: {},
  });
  if (laterFailure) {
    await expect(pending).rejects.toThrow("test_error");
    expect(upsert).not.toHaveBeenCalled();
  } else {
    await expect(pending).resolves.toBe(2);
    expect(upsert).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ subscriptionId: "a", eventId: "event", organizationId: "org" }),
      expect.objectContaining({ subscriptionId: "b", eventId: "event", organizationId: "org" }),
    ], { onConflict: "subscriptionId,eventId", ignoreDuplicates: true });
  }
  for (const { value } of select.mock.results) {
    expect(value.eq).toHaveBeenCalledWith("organizationId", "org");
    expect(value.eq).toHaveBeenCalledWith("isActive", true);
    expect(value.is).toHaveBeenCalledWith("retiredAt", null);
    expect(value.contains).toHaveBeenCalledWith("events", ["maintenance_request.created"]);
  }
});
