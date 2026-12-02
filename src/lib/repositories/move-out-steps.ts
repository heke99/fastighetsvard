import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { readWorkspaceUserLabels } from "@/lib/repositories/workspace-user-labels";
import type { MoveOutStep } from "@/lib/move-checklists";

export type MoveOutEvidence = {
  step: MoveOutStep;
  revision: string;
  recordedAt: string;
  evidenceRef: string | null;
  recordedBy: string;
};

export async function listMoveOutEvidence(organizationId: string, moveOutIds: string[]) {
  const result = new Map<string, MoveOutEvidence[]>();
  if (!moveOutIds.length) return result;
  const { data, error } = await createAdminClient().from("MoveOutStep")
    .select("moveOutId,step,revision,recordedAt,evidenceRef,recordedByUserId,MoveOutCase!inner(organizationId)")
    .in("moveOutId", moveOutIds).eq("MoveOutCase.organizationId", organizationId);
  if (error) throw new Error("Avflyttningsmomenten kunde inte läsas.");
  const names = await readWorkspaceUserLabels(organizationId, (data ?? []).flatMap(row => row.recordedByUserId ? [row.recordedByUserId] : []));
  for (const row of data ?? []) {
    const steps = result.get(row.moveOutId) ?? [];
    steps.push({
      step: row.step as MoveOutStep, revision: row.revision, recordedAt: row.recordedAt,
      evidenceRef: row.evidenceRef, recordedBy: (row.recordedByUserId && names.get(row.recordedByUserId)?.name) || "Tidigare användare",
    });
    result.set(row.moveOutId, steps);
  }
  return result;
}
