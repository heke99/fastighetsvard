import "server-only";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const contractSchema = z.object({
  id: z.string().min(1),
  contractNumber: z.string().min(1),
  status: z.enum(["DRAFT", "INTERNAL_REVIEW", "APPROVED", "SENT_FOR_SIGNING", "PARTIALLY_SIGNED", "SIGNED", "ACTIVE", "TERMINATED", "ENDED", "RESCINDED", "ARCHIVED"]),
  startDate: z.string().min(1),
  address: z.string(),
});

const caseSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["PENDING", "CONFIRMED", "CANCELLED"]),
  version: z.number().int().positive(),
  createdAt: z.string().min(1),
  oldContractId: z.string().nullable(),
  approvedEndDate: z.string().nullable(),
  terminationId: z.string().nullable(),
  responsibleUserId: z.string().nullable(),
  responsibleName: z.string().nullable(),
  newContract: contractSchema,
  oldContract: contractSchema.nullable(),
  oldContractOptions: z.array(z.object({
    id: z.string().min(1),
    contractNumber: z.string().min(1),
    address: z.string(),
    noticePeriodMonths: z.number().int().nonnegative(),
    endDate: z.string().nullable().optional(),
    earliestEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })),
});

export type InternalTransferCase = z.infer<typeof caseSchema>;

const pageSchema = z.object({ items: z.array(caseSchema), total: z.number().int().nonnegative() });
const transientCodes = new Set(["PGRST003", "57014", "55P03", "08006", "53300", "57P03"]);

export async function listInternalTransfers(page: number, pageSize: number) {
  const client = await createServerSupabaseClient();
  const args = { p_offset: (page - 1) * pageSize, p_limit: pageSize };

  // Only replay this STABLE read. A confirmation may already have committed.
  for (let attempt = 1; attempt <= 2; attempt++) {
    const started = Date.now();
    const signal = AbortSignal.timeout(4_000);
    const { data, error, status } = await client.rpc("current_admin_internal_transfers", args)
      .retry(false).abortSignal(signal);
    if (!error) {
      const parsed = pageSchema.safeParse(data);
      if (!parsed.success) throw new Error("Omflyttningsärendenas uppgifter kunde inte bekräftas.");
      return parsed.data;
    }

    const transient = ![401, 403].includes(status) && (
      transientCodes.has(error.code) || [408, 502, 503, 504].includes(status)
      || (status === 0 && (signal.aborted || !error.message.startsWith("AbortError:")))
    );
    // Never log contract data, account details, or raw database messages.
    console.warn("FaddeBo internal transfer read failed", {
      attempt, elapsedMs: Date.now() - started, status,
      code: /^(?:[A-Z0-9]{5}|PGRST[0-9]{3})$/.test(error.code) ? error.code : null,
      timeout: signal.aborted, retrying: transient && attempt === 1,
    });
    if (!transient || attempt === 2) break;
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error("Omflyttningsärendena kunde inte hämtas.");
}
