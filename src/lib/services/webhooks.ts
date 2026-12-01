import { signWebhookPayload, generateToken } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { sendPublicWebhook } from "@/lib/webhook-destination";
import {
  claimWebhookDeliveries,
  dispatchWebhookEventRecords,
  getWebhookDelivery,
  recordWebhookDeliveryAttempt,
  resetWebhookDelivery,
} from "@/lib/repositories/webhook-records";

/**
 * Utgående webhooks med HMAC-signatur, retries med exponentiell backoff
 * och dead-letter efter max antal försök.
 */

export const OUTBOUND_EVENTS = [
  "tenant.created",
  "tenant.updated",
  "contract.created",
  "contract.signed",
  "contract.activated",
  "contract.terminated",
  "unit.created",
  "unit.updated",
  "listing.published",
  "application.submitted",
  "maintenance_request.created",
  "maintenance_request.completed",
  "maintenance_request.status_changed",
  "work_order.status_changed",
  "customer.updated",
  "invoice.updated",
] as const;

export type OutboundEvent = (typeof OUTBOUND_EVENTS)[number];

/** Backoff i minuter: 1, 5, 15, 60, 240, 720. */
const BACKOFF_MINUTES = [1, 5, 15, 60, 240, 720];
const MAX_DELIVERIES_PER_RUN = 5;

/**
 * Skapa leveranser för alla aktiva prenumerationer som lyssnar på eventet.
 * Leveransen är idempotent per (subscription, eventId).
 */
export async function dispatchEvent(
  organizationId: string,
  eventType: string,
  payload: Record<string, unknown>
): Promise<number> {
  const eventId = `evt_${generateToken(16)}`;
  return dispatchWebhookEventRecords({
    organizationId,
    eventId,
    eventType,
    payload: {
      id: eventId,
      type: eventType,
      createdAt: new Date().toISOString(),
      data: payload,
    },
  });
}

/** Försök leverera en enskild webhook. */
const inFlightDeliveries = new Set<string>();
export async function attemptDelivery(deliveryId: string): Promise<boolean> {
  if (inFlightDeliveries.has(deliveryId)) return false;
  inFlightDeliveries.add(deliveryId);
  try { return await attemptClaimedDelivery(deliveryId); }
  finally { inFlightDeliveries.delete(deliveryId); }
}
async function attemptClaimedDelivery(deliveryId: string): Promise<boolean> {
  const delivery = await getWebhookDelivery(deliveryId);
  if (!delivery || delivery.subscription?.isActive !== true || delivery.subscription.retiredAt != null || !["PENDING","FAILED"].includes(delivery.status)) {
    return false;
  }

  const body = JSON.stringify(delivery.payload);
  const { header } = signWebhookPayload(delivery.subscription.secret, body);
  let success = false;
  let statusCode: number | null = null;
  let errorMessage: string | null = null;

  try {
    const res = await sendPublicWebhook(delivery.subscription.url, body, {
      "Content-Type": "application/json",
      "X-OET-Signature": header,
      "X-OET-Event": delivery.eventType,
      "X-OET-Event-Id": delivery.eventId,
      "X-OET-Delivery-Id": delivery.id,
    });
    statusCode = res.status;
    success = res.ok;
    if (!res.ok) errorMessage = `HTTP ${res.status}`;
  } catch (e) {
    errorMessage = e instanceof Error ? e.message : "Nätverksfel";
  }

  const backoffMinutes =
    BACKOFF_MINUTES[Math.min(delivery.attempts, BACKOFF_MINUTES.length - 1)];
  const result = await recordWebhookDeliveryAttempt({
    deliveryId: delivery.id,
    expectedAttempts: delivery.attempts,
    success,
    statusCode,
    error: errorMessage,
    nextAttemptAt: success ? null : new Date(Date.now() + backoffMinutes * 60_000),
  });
  return result.status === "delivered";
}

/** Processa förfallna leveranser (körs av cron/queue-worker eller API-anrop). */
export async function processPendingDeliveries(limit = MAX_DELIVERIES_PER_RUN): Promise<{ delivered: number; failed: number }> {
  const boundedLimit = Number.isSafeInteger(limit) ? Math.min(MAX_DELIVERIES_PER_RUN, Math.max(0,limit)) : MAX_DELIVERIES_PER_RUN;
  if (!boundedLimit) return {delivered:0,failed:0};
  const due = [...new Set<string>(await claimWebhookDeliveries(boundedLimit))];
  const results = await Promise.allSettled(due.map(attemptDelivery));
  let delivered = 0;
  for (const [index, result] of results.entries()) {
    if (result.status === "rejected") {
      console.error("FaddeBo webhook queue attempt failed", { deliveryId: due[index], error: result.reason });
    } else if (result.value) {
      delivered += 1;
    }
  }
  return { delivered, failed: due.length - delivered };
}

/** Köa om en misslyckad leverans inom administratörens organisation. */
export async function redeliver(organizationId: string, deliveryId: string, actorUserId: string) {
  if (!organizationId) return false;
  const current = await getWebhookDelivery(deliveryId, organizationId);
  if (!current?.subscription.isActive || (current.status !== "FAILED" && current.status !== "DEAD_LETTER")) return false;
  const delivery = await resetWebhookDelivery(organizationId, deliveryId, current.status, current.attempts);
  if (!delivery) return false;
  await audit({
    organizationId: delivery.organizationId,
    userId: actorUserId,
    action: "webhook_redelivery",
    entityType: "webhook_delivery",
    entityId: deliveryId,
  });
  return true; // Let the regular lease-based worker claim the queued retry.
}

/** Cron drains a bounded number of independent leases, never an unbounded queue. */
export async function processWebhookCronBatches():Promise<{delivered:number;failed:number}>{
  const start=performance.now(), totals={delivered:0,failed:0};
  for(let batch=0;batch<3;batch++){
    const result=await processPendingDeliveries();
    totals.delivered+=result.delivered;totals.failed+=result.failed;
    if(result.delivered+result.failed<MAX_DELIVERIES_PER_RUN||performance.now()-start>=15000)break;
  }
  return totals;
}
