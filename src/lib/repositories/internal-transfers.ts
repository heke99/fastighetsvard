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
    earliestEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })),
});

export type InternalTransferCase = z.infer<typeof caseSchema>;

export async function listInternalTransfers(page: number, pageSize: number) {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("current_admin_internal_transfers", {
    p_offset: (page - 1) * pageSize,
    p_limit: pageSize,
  });
  if (error) throw new Error("Omflyttningsärendena kunde inte hämtas.");
  const parsed = z.object({ items: z.array(caseSchema), total: z.number().int().nonnegative() }).safeParse(data);
  if (!parsed.success) throw new Error("Omflyttningsärendenas uppgifter kunde inte bekräftas.");
  return parsed.data;
}
