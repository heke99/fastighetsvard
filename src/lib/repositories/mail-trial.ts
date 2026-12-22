import "server-only";
import { getCurrentUser } from "@/lib/auth";
import type { TrialPerson } from "@/lib/mail-trial";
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
