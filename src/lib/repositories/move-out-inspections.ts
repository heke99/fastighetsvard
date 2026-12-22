import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { AssignedInspection, InspectionAssignments, MoveOutInspection } from "@/lib/move-out-inspections";

export async function listAdminMoveOutInspections(organizationId: string, terminationIds: string[]) {
  if (!terminationIds.length) return new Map<string, MoveOutInspection[]>();
  const { data, error } = await createAdminClient().rpc("admin_move_out_inspections", {
    p_organization_id: organizationId, p_termination_ids: terminationIds,
  });
  if (error) throw new Error("Avflyttningsbesiktningarna kunde inte läsas.");
  return new Map<string, MoveOutInspection[]>((data ?? []).map((row: { id: string; inspections: MoveOutInspection[] }) => [row.id, row.inspections]));
}

export async function listInspectionAssignments(terminationIds: string[]): Promise<InspectionAssignments | undefined> {
  if (!terminationIds.length) return undefined;
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("current_inspection_assignments", { p_termination_ids: terminationIds });
  if (error || !Array.isArray(data?.inspectors) || !Array.isArray(data?.assignments)) {
    throw new Error("Tilldelningar kunde inte läsas.");
  }
  return data;
}

export async function listAssignedInspections(page: number, pageSize: number): Promise<{ items: AssignedInspection[]; total: number }> {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("current_inspection_work", { p_offset: (page - 1) * pageSize, p_limit: pageSize });
  if (error || !Array.isArray(data?.items) || !Number.isInteger(data.total)) {
    throw new Error("Besiktningarna kunde inte läsas.");
  }
  return data;
}
