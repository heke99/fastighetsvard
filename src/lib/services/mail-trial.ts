import "server-only";
import { createHash } from "node:crypto";
import type { CurrentUser } from "@/lib/auth";
import type { TrialDraft, TrialPerson, TrialScope } from "@/lib/mail-trial";

type Actor = Pick<CurrentUser, "organizationId" | "supplierId" | "roleSlugs" | "permissions">;
export function trialAccess(actor: Actor, scope: TrialScope) {
  if (!actor.organizationId || actor.supplierId || !actor.roleSlugs.includes("superadmin")
    || !actor.permissions.includes("*") || process.env.VERCEL_ENV === "production"
    || (!process.env.VERCEL_ENV && process.env.NODE_ENV === "production")) return false;
  return scope === "direct" ? process.env.FADDEBO_DIRECT_MAIL_TRIAL === "true"
    : process.env.FADDEBO_GROUP_MAIL_TRIAL === "true";
}

/** Reject a review if the audience no longer matches the staff member's displayed list. */
export function trialAudienceKey(rows: TrialPerson[]) {
  return createHash("sha256").update(JSON.stringify(rows)).digest("hex");
}

type Delivery = { personId: string; subject: string; body: string } &
  ({ channel: "email"; to: string } | { channel: "portal" });

/** Pure in-memory simulation. The return value must never feed a live worker. */
export function buildTrial(rows: TrialPerson[], ids: string[], draft: TrialDraft, scope: string) {
  const chosen = new Set(ids);
  if (!chosen.size || chosen.size !== ids.length || rows.length > 2000) throw new Error("invalid_selection");
  const people = rows.filter(row => chosen.has(row.id));
  if (people.length !== chosen.size) throw new Error("changed_selection");
  const frequency = new Map<string, number>();
  for (const { email } of rows) {
    if (!/^[a-z0-9._+-]+@example\.invalid$/.test(email)) throw new Error("synthetic_only");
    frequency.set(email, (frequency.get(email) ?? 0) + 1);
  }
  const deliveries: Delivery[] = [];
  let shared = 0, missingAccount = 0, optedOut = 0;
  for (const person of people) {
    if (!person.optional) { optedOut++; continue; }
    const message = { personId: person.id, subject: draft.subject, body: draft.body };
    if (draft.channel !== "portal") {
      if (person.shared || frequency.get(person.email) !== 1) shared++;
      else deliveries.push({ ...message, channel: "email", to: person.email });
    }
    if (draft.channel !== "email") {
      if (!person.portal) missingAccount++;
      else deliveries.push({ ...message, channel: "portal" });
    }
  }
  const snapshot = createHash("sha256").update(JSON.stringify([scope, draft, people])).digest("hex");
  return { snapshot, deliveries, optedOut, missingAccount, shared };
}

export function verifyTrial(plan: ReturnType<typeof buildTrial>, snapshot: string) {
  if (snapshot !== plan.snapshot || !plan.deliveries.length) throw new Error("review_required");
  let email = 0, portal = 0;
  for (const copy of plan.deliveries) {
    if (copy.channel === "email") email++;
    else portal++;
  }
  return { email, portal };
}
