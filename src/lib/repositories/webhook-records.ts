import "server-only";
import { randomUUID } from "node:crypto";
import { readAllRelationRows, RELATION_PAGE_SIZE } from "@/lib/repositories/relation-pagination";
import { createAdminClient } from "@/lib/supabase/admin";

type Row = Record<string, any>;

function fail(operation: string, error: { code?: string } | null): never {
  throw new Error(`${operation} misslyckades (${error?.code ?? "database_error"}).`);
}

export async function dispatchWebhookEventRecords(input: {
  organizationId: string;
  eventId: string;
  eventType: string;
  payload: Record<string, unknown>;
}) {
  const admin = createAdminClient();
  const { data: subscriptions, error } = await readAllRelationRows((afterId) => {
    const page = admin.from("WebhookSubscription")
      .select("id")
      .eq("organizationId", input.organizationId)
      .eq("isActive", true)
      .is("retiredAt", null)
      .contains("events", [input.eventType])
      .order("id").limit(RELATION_PAGE_SIZE);
    return afterId === null ? page : page.gt("id", afterId);
  });
  if (error) fail("Webhook-prenumerationer för event", error);
  if (!subscriptions?.length) return 0;
  const nextAttemptAt = new Date().toISOString();
  const rows = subscriptions.map((subscription) => ({
    id: randomUUID(),
    organizationId: input.organizationId,
    subscriptionId: subscription.id,
    eventId: input.eventId,
    eventType: input.eventType,
    payload: input.payload,
    status: "PENDING",
    nextAttemptAt,
  }));
  const { error: insertError } = await admin
    .from("WebhookDelivery")
    .upsert(rows, { onConflict: "subscriptionId,eventId", ignoreDuplicates: true });
  if (insertError) fail("Skapa webhook-leveranser", insertError);
  return rows.length;
}

export async function getWebhookDelivery(deliveryId: string, organizationId?: string): Promise<Row | null> {
  const admin = createAdminClient();
  const query = admin.from("WebhookDelivery")
    .select("id,organizationId,subscriptionId,eventId,eventType,payload,status,attempts")
    .eq("id", deliveryId);
  if (organizationId !== undefined) query.eq("organizationId", organizationId);
  const { data, error } = await query.maybeSingle();
  if (error) fail("Webhook-leverans", error);
  if (!data) return null;
  const { data: subscription, error: subscriptionError } = await admin
    .from("WebhookSubscription")
    .select("id,url,secret,isActive,retiredAt")
    .eq("id", data.subscriptionId)
    .eq("organizationId", data.organizationId)
    .maybeSingle();
  if (subscriptionError) fail("Webhook-leveransens prenumeration", subscriptionError);
  if (!subscription) return null;
  return { ...(data as unknown as Row), subscription: subscription as unknown as Row } as Row;
}

export async function recordWebhookDeliveryAttempt(input: {
  deliveryId: string;
  expectedAttempts: number;
  success: boolean;
  statusCode: number | null;
  error: string | null;
  nextAttemptAt: Date | null;
}) {
  const { data, error } = await createAdminClient().rpc("record_webhook_delivery_attempt", {
    p_delivery_id: input.deliveryId,
    p_expected_attempts: input.expectedAttempts,
    p_success: input.success,
    p_status_code: input.statusCode,
    p_error: input.error,
    p_next_attempt_at: input.nextAttemptAt?.toISOString() ?? null,
  });
  if (error) fail("Registrera webhook-försök", error);
  return data as { status: "delivered" | "failed" | "dead_letter" | "stale" };
}

export async function claimWebhookDeliveries(limit: number): Promise<string[]> {
  const { data, error } = await createAdminClient().rpc("claim_webhook_deliveries", {
    p_limit: limit,
  });
  if (error) fail("Claima webhook-leveranser", error);
  return (data ?? []).map((row: { id: string }) => row.id);
}

export async function resetWebhookDelivery(
  organizationId: string,
  deliveryId: string,
  expectedStatus: "FAILED" | "DEAD_LETTER",
  expectedAttempts: number,
) {
  const { data, error } = await createAdminClient()
    .from("WebhookDelivery")
    .update({
      status: "PENDING",
      nextAttemptAt: new Date().toISOString(),
      attempts: 0,
      lastError: null,
      lastStatusCode: null,
    })
    .eq("id", deliveryId)
    .eq("organizationId", organizationId)
    .eq("status", expectedStatus)
    .is("deliveredAt", null)
    .eq("attempts", expectedAttempts)
    .select("id,organizationId")
    .maybeSingle();
  if (error) fail("Återställ webhook-leverans", error);
  return data as unknown as Row | null;
}

export async function dispatchOutboxWebhooks(limit = 25) {
  const { data, error } = await createAdminClient().rpc("dispatch_outbox_webhooks", {
    p_limit: limit,
  }).single();
  if (error) fail("Skapa leveranser från händelsekön", error);
  const receipt = data as { processed: number; deliveries: number; failed: number } | null;
  if (!receipt || ![receipt.processed, receipt.deliveries, receipt.failed].every(value => Number.isSafeInteger(value) && value >= 0)) {
    throw new Error("Händelsekön saknar en giltig kvittens.");
  }
  return receipt;
}
