import "server-only";
import { getCurrentUser } from "@/lib/auth";
import type { TrialPerson, TrialReceipt, TrialSummary } from "@/lib/mail-trial";
import { trialAccess } from "@/lib/services/mail-trial";
import { createAdminClient } from "@/lib/supabase/admin";

export async function readTrial(person: string | null) {
  const actor = await getCurrentUser({ onUnavailable: "throw" });
  if (!actor || !trialAccess(actor, person === null ? "group" : "direct")) return null;
  const { data, error } = await createAdminClient().rpc("read_mail_trial_audience", {
    p_org: actor.organizationId, p_actor: actor.id, p_person: person,
  });
  if (error || !Array.isArray(data)) throw new Error("Provurvalet kunde inte läsas. Kontrollera behörighet och gränsen på 2 000 personer.");
  const rows = data as TrialPerson[];
  if (person !== null && (rows.length !== 1 || rows[0].id !== person)) return null;
  return { rows, actor };
}

export async function trialQueue(person: string | null, command: "enqueue" | "status" | "pause" | "resume" | "claim" | "receipt", request: object) {
  const actor = await getCurrentUser({ onUnavailable: "throw" });
  if (!actor || !trialAccess(actor, person === null ? "group" : "direct")
    || process.env.FADDEBO_MAIL_TRIAL_QUEUE !== "true") throw new Error("trial_disabled");
  const { data, error } = await createAdminClient().rpc("mail_trial_command", {
    p_org: actor.organizationId, p_actor: actor.id, p_person: person, p_command: command, p_request: request,
  });
  if (error || !data) throw new Error("trial_unavailable");
  const { lease, ...summary } = data as TrialSummary & { lease: string | null };
  return { lease, summary };
}

export async function trialReceipts(person: string | null, batch: string, page: number) {
  // Review only a server-authorized batch, including after a page reload or role change.
  const { summary } = await trialQueue(person, "status", { id: batch });
  const result = await createAdminClient().from("MailTrialDelivery")
    .select("id,personId,channel,status,attempts,history", { count: "exact" })
    .eq("batchId", summary.id).order("id").range((page - 1) * 20, page * 20 - 1);
  if (result.error || result.count === null) throw new Error("trial_receipts_unavailable");
  return { rows: result.data as TrialReceipt[], total: result.count, page };
}
