import "server-only";
import { randomUUID } from "node:crypto";
import { getBranding } from "@/lib/branding";
import { renderMaintenanceInternalAlertEmail, renderMaintenanceReceiptEmail, renderInterestMail, sendEmail, type SendEmailInput } from "@/lib/email";
import { encryptSecret,decryptSecret } from "@/lib/crypto";
import {
  getMaintenanceNotificationContext,
  toMaintenanceEmailInput,
} from "@/lib/repositories/maintenance-notifications";
import { createAdminClient } from "@/lib/supabase/admin";

type MaintenanceMailJob = {
  id: string;
  organizationId: string;
  aggregateId: string;
  eventType: "maintenance.mail.internal" | "maintenance.mail.receipt" | "interest.mail.internal" | "interest.mail.receipt";
  recipient: string | null;
  attemptCount: number;
  createdAt: string;
  payload?: { firstAttemptAt?: string; frozenEmail?: string };
};

export function maintenanceMailRetryFailure(job: Pick<MaintenanceMailJob, "attemptCount" | "payload">, now = Date.now()) {
  const first = job.payload?.firstAttemptAt;
  if (job.attemptCount > 1 && (!first || !job.payload?.frozenEmail)) return "legacy_delivery_requires_review";
  if (first) {
    const instant = Date.parse(first);
    if (!Number.isFinite(instant) || instant > now + 300_000 || now - instant >= 23 * 3_600_000) return "retry_window_expired";
  }
  return null;
}

async function renewMaintenanceMailLease(job: MaintenanceMailJob, workerId: string) {
  const now = Date.now();
  const renewed = await createAdminClient().from("OutboxEvent")
    .update({ leaseExpiresAt: new Date(now + 120_000).toISOString() })
    .eq("id", job.id).eq("organizationId", job.organizationId).eq("status", "PROCESSING")
    .eq("claimedBy", workerId).gt("leaseExpiresAt", new Date(now).toISOString()).select("id").maybeSingle();
  if (renewed.error || !renewed.data) throw new Error("maintenance_mail_lease_lost");
}

async function verifyReceiptRecipient(job: MaintenanceMailJob) {
  if (!job.recipient?.trim()) throw new Error("maintenance_recipient_missing");
  let currentEmail: string | null | undefined;
  if (job.eventType === "interest.mail.receipt") {
    const { data, error } = await createAdminClient().from("PublicIntake").select("email")
      .eq("organizationId", job.organizationId).eq("kind", "interest").eq("id", job.aggregateId).maybeSingle();
    if (error || !data) throw new Error("interest_context_missing");
    currentEmail = data.email;
  } else {
    const context = await getMaintenanceNotificationContext(job.organizationId, job.aggregateId);
    if (!context) throw new Error("maintenance_context_missing");
    currentEmail = context.person?.email ?? context.guest?.email;
  }
  if (!currentEmail || currentEmail.trim().toLowerCase() !== job.recipient.trim().toLowerCase()) {
    throw new Error("maintenance_recipient_changed");
  }
}

export async function deliverMaintenanceMail(job: MaintenanceMailJob,workerId:string) {
  const blocked = maintenanceMailRetryFailure(job);
  if (blocked) throw new Error(blocked);
  if (job.payload?.frozenEmail) {
    const input=JSON.parse(decryptSecret(job.payload.frozenEmail)) as SendEmailInput;
    if(input.idempotencyKey!==`maintenance-mail/${job.id}`) throw new Error("mail_snapshot_mismatch");
    if (job.eventType.endsWith(".receipt")) {
      if (input.to !== job.recipient) throw new Error("mail_snapshot_mismatch");
      await verifyReceiptRecipient(job);
    }
    await renewMaintenanceMailLease(job, workerId);
    await sendEmail(input);
    return;
  }
  const key = `maintenance-mail/${job.id}`;
  let rendered:SendEmailInput|null;
  if(job.eventType==="interest.mail.internal"||job.eventType==="interest.mail.receipt"){
    const {data,error}=await createAdminClient().from("PublicIntake").select("id,email").eq("organizationId",job.organizationId).eq("kind","interest").eq("id",job.aggregateId).maybeSingle();
    if(error||!data)throw new Error("interest_context_missing");
    rendered=job.eventType==="interest.mail.internal"?renderInterestMail(getBranding().leasingEmail,data.id,true,key):job.recipient&&job.recipient===data.email?renderInterestMail(job.recipient,data.id,false,key):null;
  }else{
    const context=await getMaintenanceNotificationContext(job.organizationId,job.aggregateId);
    if(!context)throw new Error("maintenance_context_missing");
    const input=toMaintenanceEmailInput(context);
    const currentEmail = context.person?.email ?? context.guest?.email;
    rendered=job.eventType==="maintenance.mail.internal"?renderMaintenanceInternalAlertEmail(getBranding().faultReportEmail,input,key):job.recipient && currentEmail && job.recipient.trim().toLowerCase() === currentEmail.trim().toLowerCase()?renderMaintenanceReceiptEmail(job.recipient,input,key):null;
  }
  if(!rendered) throw new Error("maintenance_recipient_missing");
  const payload={...job.payload,firstAttemptAt:job.payload?.firstAttemptAt??new Date().toISOString(),frozenEmail:encryptSecret(JSON.stringify(rendered))};
  const saved=await createAdminClient().from("OutboxEvent").update({payload}).eq("id",job.id).eq("organizationId",job.organizationId).eq("status","PROCESSING").eq("claimedBy",workerId).select("id").maybeSingle();
  if(saved.error||!saved.data)throw new Error("mail_snapshot_not_saved");
  job.payload=payload;
  await renewMaintenanceMailLease(job, workerId);
  await sendEmail(rendered);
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
      const retryFailure = maintenanceMailRetryFailure(job, now);
      if (retryFailure) {
        status = "DEAD_LETTER";
        lastError = retryFailure;
      } else {
        await deliverMaintenanceMail(job,workerId);
      }
    } catch {
      status = job.attemptCount >= 6 ? "DEAD_LETTER" : "FAILED";
      lastError = "email_delivery_failed";
    }
    const { data: finished, error: finishError } = await admin.from("OutboxEvent").update({
      status,
      lastError,
      ...(status==="COMPLETED" ? {payload:{firstAttemptAt:job.payload?.firstAttemptAt??null}} : {}),
      claimedAt: null,
      claimedBy: null,
      leaseExpiresAt: null,
      completedAt: status === "COMPLETED" ? new Date().toISOString() : null,
      deadLetterAt: status === "DEAD_LETTER" ? new Date().toISOString() : null,
      nextAttemptAt: new Date(now + Math.min(60, 2 ** job.attemptCount) * 60_000).toISOString(),
    }).eq("id", job.id).eq("organizationId", job.organizationId).eq("status", "PROCESSING").eq("claimedBy", workerId).select("id").maybeSingle();
    if (finishError || !finished) throw new Error("Aviseringsjobbet kunde inte kvitteras.");
    return status;
  }));
  return {
    sent: results.filter((result) => result.status === "fulfilled" && result.value === "COMPLETED").length,
    failed: results.filter((result) => result.status === "rejected" || result.value !== "COMPLETED").length,
  };
}
