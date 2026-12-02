"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { sha256 } from "@/lib/crypto";
import { reviewTenantImportSourceRecord } from "@/lib/repositories/tenant-import-records";
import { parseTenantCsv, prepareTenantImportRows } from "@/lib/services/tenants";
import type { AdminFormState } from "../../actions";

const reviewInput = z.object({
  jobId: z.string().uuid(),
  csv: z.string().min(1).max(750_000),
  rowNumber: z.coerce.number().int().min(1).max(2000).optional(),
  attempt: z.string().uuid().optional(),
});

export async function reviewImportSourceAction(_previous: AdminFormState, form: FormData): Promise<AdminFormState> {
  try {
    const user = await requirePermission("imports", "create");
    const parsed = reviewInput.safeParse(Object.fromEntries(form));
    if (!parsed.success) return { status: "error", message: "Välj originalfilen och kontrollera kolumnkopplingen." };
    const { csv, jobId, rowNumber, attempt } = parsed.data;
    const { rows, errors } = parseTenantCsv(csv);
    if (errors.length) return { status: "error", message: errors.join(" ") };
    const job = await reviewTenantImportSourceRecord({
      organizationId: user.organizationId!, actorUserId: user.id, jobId,
      rows: prepareTenantImportRows(rows), mappedSourceHash: sha256(csv), rowNumber, attempt,
    });
    if (rowNumber !== undefined) {
      revalidatePath("/admin/hyresgaster");
      revalidatePath("/admin/hyresgaster/import");
    }
    return { status: "success", data: { job, csv, reviewedRow: rowNumber } };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Importunderlaget kunde inte kontrolleras." };
  }
}
