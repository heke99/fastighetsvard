"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { sha256 } from "@/lib/crypto";
import { ImportSourceChangedError, reviewTenantImportSourceRecord, tenantImportJobCommand } from "@/lib/repositories/tenant-import-records";
import { parseTenantCsv, prepareTenantImportRows, previewTenantImport, signTenantImportPreview, verifyTenantImportPreview } from "@/lib/services/tenants";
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
    const decisions = String(form.get("decisions") ?? "");
    const proof = String(form.get("proof") ?? "");
    let decision: string | undefined;
    if (rowNumber !== undefined) {
      if (!verifyTenantImportPreview(proof,user.organizationId!,user.id,csv,`retry:${jobId}:${decisions}`)) {
        return {status:"error",message:"Kontrollera originalfilen på nytt innan du omprövar raden."};
      }
      decision = JSON.parse(decisions)[rowNumber-1];
      if (!decision || !/^[0-9a-f]{64}$/.test(decision)) return {status:"error",message:"Raden behöver granskas igen."};
    }
    const prepared = prepareTenantImportRows(rows);
    const job = await reviewTenantImportSourceRecord({
      organizationId: user.organizationId!, actorUserId: user.id, jobId,
      rows: prepared, mappedSourceHash: sha256(csv), rowNumber, attempt, decision,
    }).catch(async error => {
      // A new validation rule may change the normalized hash of an older file.
      // Permit exact-byte report recovery only. Never authorize a write here.
      if (rowNumber !== undefined || !(error instanceof ImportSourceChangedError)) throw error;
      const saved = await tenantImportJobCommand({organizationId:user.organizationId!,actorUserId:user.id,command:"read",jobId});
      if (saved.mappedSourceHash !== sha256(csv) || rows.length !== saved.totalRows) throw error;
      return {...saved,reportOnly:true};
    });
    if ("reportOnly" in job) return {status:"success",data:{job,csv,reportOnly:true}};
    if (rowNumber !== undefined) {
      revalidatePath("/admin/hyresgaster");
      revalidatePath("/admin/hyresgaster/import");
    }
    if (job.status === "COMPLETED" || job.status === "COMPLETED_WITH_ERRORS") {
      const current = (await previewTenantImport(user.organizationId!,rows,user.id)).map(result => {
        const row = prepared[result.row-1];
        return row && ("partyCount" in row || row.partyRole === "CO_TENANT") ?
          { row:result.row, status:"error", message:"Granska hela avtalsgruppen tillsammans i en ny import." } : result;
      });
      const refreshed = JSON.stringify(current.map(result => result.status === "created" && "decision" in result ? result.decision : null));
      const retryProof = signTenantImportPreview(user.organizationId!,user.id,csv,`retry:${jobId}:${refreshed}`);
      return { status:"success", data:{job,csv,reviewedRow:rowNumber, current,decisions:refreshed,retryProof} };
    }
    return { status: "success", data: { job, csv, reviewedRow: rowNumber } };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Importunderlaget kunde inte kontrolleras." };
  }
}
