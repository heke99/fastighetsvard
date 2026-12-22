import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { getAppUrl } from "@/lib/app-url";
import { cleanEnvValue } from "@/lib/env-value";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { renderPortalNotificationEmail, sendEmail, type SendEmailInput } from "@/lib/email";
import { getPortalMailContext, type PortalMailJob } from "@/lib/repositories/portal-mail";
import { createAdminClient } from "@/lib/supabase/admin";

type DeliveryOutcome = "sent" | "skipped";

export async function deliverPortalMail(job: PortalMailJob, workerId: string): Promise<DeliveryOutcome> {
  // Check the current source, preferences and verified address on every attempt,
  // including frozen retries. An email change never redirects an old snapshot.
  const context = await getPortalMailContext(job);
  if (!context) return "skipped";
  const idempotencyKey = `portal-mail/${job.id}`;
  let email: SendEmailInput;
  if (job.payload.frozenEmail) {
    email = JSON.parse(decryptSecret(job.payload.frozenEmail)) as SendEmailInput;
    if (email.idempotencyKey !== idempotencyKey) throw new Error("portal_mail_snapshot_mismatch");
    if (email.to !== context.email) return "skipped";
  } else {
    email = renderPortalNotificationEmail(context.kind, context.email, {
      url: new URL(context.path, getAppUrl()).toString(),
    }, idempotencyKey);
    const payload = { ...job.payload,
      firstAttemptAt: job.payload.firstAttemptAt ?? new Date().toISOString(),
      frozenEmail: encryptSecret(JSON.stringify(email)),
    };
    const saved = await createAdminClient().from("OutboxEvent").update({ payload })
      .eq("id", job.id).eq("organizationId", job.organizationId).eq("status", "PROCESSING")
      .eq("claimedBy", workerId).select("id").maybeSingle();
    if (saved.error || !saved.data) throw new Error("portal_mail_snapshot_not_saved");
    job.payload = payload;
  }
  // Fence every external call, including an already frozen retry. A snapshot
  // existing does not prove that this worker still owns an unexpired lease.
  // Renew the currently held lease only; an expired/reassigned/completed job
  // must never be resurrected here, even if its eligibility was checked earlier.
  const now = Date.now();
  const renewed = await createAdminClient().from("OutboxEvent")
    .update({ leaseExpiresAt: new Date(now + 120_000).toISOString() })
    .eq("id", job.id).eq("organizationId", job.organizationId).eq("status", "PROCESSING")
    .eq("claimedBy", workerId).gt("leaseExpiresAt", new Date(now).toISOString())
    .select("id").maybeSingle();
  if (renewed.error || !renewed.data) throw new Error("portal_mail_lease_lost");
  job.payload.providerId = await sendEmail({ ...email, requireProvider: true });
  if (job.payload.kind === "offer_sent") {
    job.payload.offerMailbox = createHash("sha256").update(job.id + ":" + context.email).digest("hex");
  }
  return "sent";
}

/** A separate opt-in prevents failed sender DNS from exhausting newly queued mail. */
export async function processPortalMailQueue() {
  if (cleanEnvValue(process.env.PORTAL_EMAIL_ENABLED) !== "true") {
    return { enabled: false, sent: 0, skipped: 0, failed: 0 };
  }
  const admin = createAdminClient();
  const workerId = `portal-mail-${randomUUID()}`;
  const claimed = await admin.rpc("claim_portal_mail", { p_worker_id: workerId, p_limit: 10 });
  if (claimed.error) throw new Error("portal_mail_claim_failed");
  const results = await Promise.allSettled(((claimed.data ?? []) as PortalMailJob[]).map(async (job) => {
    let status = "COMPLETED";
    let outcome: DeliveryOutcome | "failed" = "sent";
    let lastError: string | null = null;
    const now = Date.now();
    try {
      const firstAttempt = Date.parse(job.payload?.firstAttemptAt ?? "");
      if ((job.attemptCount > 1 && !Number.isFinite(firstAttempt))
        || (Number.isFinite(firstAttempt) && now - firstAttempt >= 23 * 3_600_000)) {
        status = "DEAD_LETTER";
        lastError = "retry_window_expired";
        outcome = "failed";
      } else {
        outcome = await deliverPortalMail(job, workerId);
        if (outcome === "skipped") lastError = "recipient_or_source_no_longer_eligible";
      }
    } catch (error) {
      const failure = error instanceof Error && "deliveryFailure" in error ? error.deliveryFailure : undefined;
      // An uncertain acceptance must be reconciled before authorising another call.
      status = failure === "unknown" || failure === "permanent" || job.attemptCount >= 6 ? "DEAD_LETTER" : "FAILED";
      outcome = "failed";
      lastError = failure === "unknown" || failure === "permanent" || failure === "temporary"
        ? `email_delivery_${failure}` : "email_delivery_failed";
    }
    const finished = await admin.from("OutboxEvent").update({
      status, lastError,
      ...(status === "COMPLETED" ? { payload: { kind: job.payload.kind, personId: job.payload.personId,
        firstAttemptAt: job.payload.firstAttemptAt ?? null, deliveryOutcome: outcome,
        ...(job.payload.offerMailbox ? { offerMailbox: job.payload.offerMailbox } : {}),
        ...(job.payload.originalJobId ? { originalJobId: job.payload.originalJobId } : {}),
        ...(job.payload.providerId ? { providerId: job.payload.providerId, providerStatus: "accepted" } : {}) } } : {}),
      claimedAt: null, claimedBy: null, leaseExpiresAt: null,
      completedAt: status === "COMPLETED" ? new Date().toISOString() : null,
      deadLetterAt: status === "DEAD_LETTER" ? new Date().toISOString() : null,
      nextAttemptAt: new Date(now + Math.min(60, 2 ** job.attemptCount) * 60_000).toISOString(),
    }).eq("id", job.id).eq("organizationId", job.organizationId).eq("status", "PROCESSING")
      .eq("claimedBy", workerId).select("id").maybeSingle();
    if (finished.error || !finished.data) throw new Error("portal_mail_acknowledgement_failed");
    return outcome;
  }));
  return {
    enabled: true,
    sent: results.filter((r) => r.status === "fulfilled" && r.value === "sent").length,
    skipped: results.filter((r) => r.status === "fulfilled" && r.value === "skipped").length,
    failed: results.filter((r) => r.status === "rejected" || r.value === "failed").length,
  };
}
