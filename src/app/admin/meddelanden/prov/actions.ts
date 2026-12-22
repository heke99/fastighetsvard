"use server";

import { z } from "zod";
import { filterTrial } from "@/lib/mail-trial";
import { readTrial } from "@/lib/repositories/mail-trial";
import { buildTrial, trialAccess, verifyTrial } from "@/lib/services/mail-trial";

const id = z.string().min(1).max(128);
const inputSchema = z.object({
  person: id.nullable(), ids: z.array(id).min(1).max(2000),
  search: z.string().max(120), filter: z.string().max(300),
  draft: z.object({ subject: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(8000),
    channel: z.enum(["email", "portal", "both"]) }),
  snapshot: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
});

export async function simulateTrial(input: z.input<typeof inputSchema>) {
  try {
    const { person, ids, search, filter, draft, snapshot } = inputSchema.parse(input);
    const audience = await readTrial(person);
    if (!audience || (person !== null && (ids.length !== 1 || ids[0] !== person))) return null;
    const { rows, actor } = audience;
    const matches = new Set(filterTrial(rows, filter, search).map(row => row.id));
    if (ids.some(value => !matches.has(value))) return null;
    const scope = JSON.stringify([actor.organizationId, actor.id, person, search, filter]);
    const plan = buildTrial(rows, ids, draft, scope);
    if (!trialAccess(actor, person === null ? "group" : "direct")) return null;
    const counts = snapshot ? verifyTrial(plan, snapshot) : {
      email: plan.deliveries.filter(item => item.channel === "email").length,
      portal: plan.deliveries.filter(item => item.channel === "portal").length,
    };
    return { ...counts, snapshot: plan.snapshot, shared: plan.shared, missingAccount: plan.missingAccount,
      optedOut: plan.optedOut, confirmed: snapshot !== null };
  } catch {
    return null;
  }
}
