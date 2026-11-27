import "server-only";
import { randomUUID } from "node:crypto";
import { getBranding } from "@/lib/branding";
import { sendMaintenanceInternalAlertEmail, sendMaintenanceReceiptEmail } from "@/lib/email";
import {
  getMaintenanceNotificationContext,
  toMaintenanceEmailInput,
} from "@/lib/repositories/maintenance-notifications";
import { createAdminClient } from "@/lib/supabase/admin";

type MaintenanceMailJob = {
  id: string;
  organizationId: string;
  aggregateId: string;
  eventType: "maintenance.mail.internal" | "maintenance.mail.receipt";
  recipient: string | null;
  attemptCount: number;
  createdAt: string;
};

export async function deliverMaintenanceMail(job: MaintenanceMailJob) {
  const context = await getMaintenanceNotificationContext(job.organizationId, job.aggregateId);
  if (!context) return;
  const input = toMaintenanceEmailInput(context);
  const key = `maintenance-mail/${job.id}`;
  if (job.eventType === "maintenance.mail.internal") {
    await sendMaintenanceInternalAlertEmail(getBranding().faultReportEmail, input, key);
  } else if (job.recipient) {
    await sendMaintenanceReceiptEmail(job.recipient, input, key);
  }
}

export async function processMaintenanceMailQueue() {
  const admin = createAdminClient();
  const workerId = `maintenance-mail-${randomUUID()}`;
  const { data, error } = await admin.rpc("claim_maintenance_mail", { p_worker_id: workerId, p_limit: 10 });
  if (error) throw new Error("Aviseringskön för felanmälan kunde inte hämtas.");

  const results = await Promise.allSettled(((data ?? []) as MaintenanceMailJob[]).map(async (job) => {
    const now = Date.now();
    let status = "COMPLETED";
    let lastError: string | null = null;
    try {
      // Resend keeps an idempotency key for 24 hours. Do not retry an uncertain
      // delivery after that window, even if the worker was offline.
      const createdAt = Date.parse(/Z$|[+-]\d{2}:\d{2}$/i.test(job.createdAt) ? job.createdAt : `${job.createdAt}Z`);
      if (job.attemptCount > 1 && now - createdAt >= 23 * 3_600_000) {
        status = "DEAD_LETTER";
        lastError = "retry_window_expired";
      } else {
        await deliverMaintenanceMail(job);
      }
    } catch {
      status = job.attemptCount >= 6 ? "DEAD_LETTER" : "FAILED";
      lastError = "email_delivery_failed";
    }
    const { error: finishError } = await admin.from("OutboxEvent").update({
      status,
      lastError,
      claimedAt: null,
      claimedBy: null,
      leaseExpiresAt: null,
      completedAt: status === "COMPLETED" ? new Date().toISOString() : null,
      deadLetterAt: status === "DEAD_LETTER" ? new Date().toISOString() : null,
      nextAttemptAt: new Date(now + Math.min(60, 2 ** job.attemptCount) * 60_000).toISOString(),
    }).eq("id", job.id).eq("status", "PROCESSING").eq("claimedBy", workerId);
    if (finishError) throw new Error("Aviseringsjobbet kunde inte kvitteras.");
    return status;
  }));
  return {
    sent: results.filter((result) => result.status === "fulfilled" && result.value === "COMPLETED").length,
    failed: results.filter((result) => result.status === "rejected" || result.value !== "COMPLETED").length,
  };
}
