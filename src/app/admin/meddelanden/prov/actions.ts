"use server";

import { z } from "zod";
import { filterTrial } from "@/lib/mail-trial";
import { readTrial, trialQueue, trialReceipts } from "@/lib/repositories/mail-trial";
import { buildTrial, trialAccess, trialAudienceKey, verifyTrial } from "@/lib/services/mail-trial";

const id = z.string().min(1).max(128);
const inputSchema = z.object({
  person: id.nullable(), ids: z.array(id).min(1).max(2000),
  audienceKey: z.string().regex(/^[a-f0-9]{64}$/),
  search: z.string().max(120), filter: z.string().max(2400),
  draft: z.object({ subject: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(8000),
    channel: z.enum(["email", "portal", "both"]) }),
  persist: z.boolean().optional(),
  snapshot: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
});

export async function simulateTrial(input: z.input<typeof inputSchema>) {
  try {
    const { person, ids, search, filter, audienceKey, draft, snapshot, persist } = inputSchema.parse(input);
    const audience = await readTrial(person);
    if (!audience || (person !== null && (ids.length !== 1 || ids[0] !== person))) return null;
    const { rows, actor } = audience;
    if (trialAudienceKey(rows) !== audienceKey) return null;
    const matches = new Set(filterTrial(rows, filter, search).map(row => row.id));
    if (ids.some(value => !matches.has(value))) return null;
    const scope = JSON.stringify([actor.organizationId, actor.id, person, search, filter]);
    const plan = buildTrial(rows, ids, draft, scope);
    if (!trialAccess(actor, person === null ? "group" : "direct")) return null;
    const counts = snapshot ? verifyTrial(plan, snapshot) : {
      email: plan.deliveries.filter(item => item.channel === "email").length,
      portal: plan.deliveries.filter(item => item.channel === "portal").length,
    };
    let queueId: string | undefined;
    if (persist) {
      if (!snapshot) return null;
      const people = new Map(rows.map(row => [row.id, row]));
      const copies = plan.deliveries.map(item => ({ person: people.get(item.personId), channel: item.channel }));
      queueId = (await trialQueue(person, "enqueue", { snapshot, copies })).summary.id;
    }
    return { ...counts, queueId, snapshot: plan.snapshot, shared: plan.shared, missingAccount: plan.missingAccount,
      optedOut: plan.optedOut, confirmed: snapshot !== null };
  } catch {
    return null;
  }
}

const controlSchema = z.object({
  person: id.nullable(), batch: z.uuid(),
  command: z.enum(["status", "pause", "resume", "delivered", "temporary", "permanent", "bounced", "unknown"]),
});

export async function controlTrial(input: z.input<typeof controlSchema>) {
  try {
    const { person, batch, command } = controlSchema.parse(input);
    if (command === "pause" || command === "resume" || command === "status") {
      return (await trialQueue(person, command, { id: batch })).summary;
    }
    const { lease, summary } = await trialQueue(person, "claim", { id: batch });
    if (!lease || !summary.claimed) return summary;
    // Simulated receipts only. No provider, portal write, or production worker.
    return (await trialQueue(person, "receipt", { id: batch, lease, result: command })).summary;
  } catch {
    return null;
  }
}

export async function readTrialReceipts(person: string | null, batch: string, page: number) {
  try {
    return await trialReceipts(id.nullable().parse(person), z.uuid().parse(batch), z.number().int().min(1).max(200).parse(page));
  } catch {
    return null;
  }
}
