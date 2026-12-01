import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import type { MoveOutInspection } from "@/lib/move-out-inspections";

export async function listAdminMoveOutInspections(organizationId: string, terminationIds: string[]) {
  if (!terminationIds.length) return new Map<string, MoveOutInspection[]>();
  const { data, error } = await createAdminClient().rpc("admin_move_out_inspections", {
    p_organization_id: organizationId, p_termination_ids: terminationIds,
  });
  if (error) throw new Error("Avflyttningsbesiktningarna kunde inte läsas.");
  return new Map<string, MoveOutInspection[]>((data ?? []).map((row: { id: string; inspections: MoveOutInspection[] }) => [row.id, row.inspections]));
}
