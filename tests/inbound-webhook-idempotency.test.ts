import { expect, it, vi } from "vitest";
import { createInboundWebhookEvent } from "@/lib/repositories/inbound-webhook-records";

const mocks = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: mocks.from }) }));
vi.mock("@/lib/repositories/integration-records", () => ({}));

it("preserves the first event, rejects conflicting content and isolates organization IDs", async () => {
  type Event = { id: string; organizationId: string; provider: string; eventId: string; eventType: string; payload: unknown };
  const rows = new Map<string, Event>();
  const key = (r: Pick<Event, "organizationId" | "provider" | "eventId">) =>
    JSON.stringify([r.organizationId, r.provider, r.eventId]);
  mocks.from.mockImplementation(() => {
    const filters = { organizationId: "", provider: "", eventId: "" };
    const query = {
      upsert: (row: Event, options: { onConflict: string; ignoreDuplicates: boolean }) => {
        expect(options).toEqual({ onConflict: "organizationId,provider,eventId", ignoreDuplicates: true });
        const found = rows.has(key(row));
        if (!found) rows.set(key(row), row);
        return { select: () => ({ maybeSingle: async () => ({ data: found ? null : row, error: null }) }) };
      },
      select: () => query,
      eq: (field: keyof typeof filters, value: string) => { filters[field] = value; return query; },
      single: async () => ({ data: rows.get(key(filters)), error: null }),
    };
    return query;
  });

  const request = { organizationId: "a", provider: "mock", eventId: "event", eventType: "invoice.updated", payload: { data: { amount: 50, currency: "SEK" } } };
  const original = await createInboundWebhookEvent(request);
  expect(original).toMatchObject({ duplicate: false, conflict: false });
  const duplicate = await createInboundWebhookEvent({ ...request, payload: { data: { currency: "SEK", amount: 50 } } });
  expect(duplicate).toMatchObject({ id: original.id, duplicate: true, conflict: false });
  expect(await createInboundWebhookEvent({ ...request, payload: { data: { amount: 60 } } }))
    .toMatchObject({ id: original.id, duplicate: true, conflict: true });
  expect(await createInboundWebhookEvent({ ...request, eventType: "payment.updated" }))
    .toMatchObject({ id: original.id, duplicate: true, conflict: true });
  expect(await createInboundWebhookEvent({ ...request, organizationId: "b" }))
    .toMatchObject({ duplicate: false, conflict: false });
  expect(await createInboundWebhookEvent({ ...request, eventId: "new" }))
    .toMatchObject({ duplicate: false, conflict: false });
  expect(rows.get(key(request))?.payload).toEqual(request.payload);
});
