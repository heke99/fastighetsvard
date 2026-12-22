"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission, requireStaff } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { AdminFormState } from "../actions";

const inspection = z.object({
  terminationId: z.string().min(1).max(100),
  type: z.enum(["PRE_MOVE_OUT", "FINAL"]),
  version: z.coerce.number().int().positive(),
});

const command = z.discriminatedUnion("intent", [
  inspection.extend({ intent: z.literal("assign"), inspectorId: z.string().max(100) }),
  inspection.extend({ intent: z.literal("record"), protocol: z.string().trim().min(1).max(4000), confirmed: z.literal("yes") }),
]);

export async function changeInspectionAction(_previous: AdminFormState, form: FormData): Promise<AdminFormState> {
  try {
    await requireStaff();
    await requirePermission("inspections", "update");
    const values = command.safeParse(Object.fromEntries(form));
    if (!values.success) return { status: "error", message: "Kontrollera uppgifterna och bekräfta ditt val." };
    const input = values.data;
    if (input.intent === "assign") {
      await requirePermission("contracts", "update");
      await requirePermission("terminations", "read");
    }
    const client = await createServerSupabaseClient();
    const params = { p_termination_id: input.terminationId, p_type: input.type, p_expected_version: input.version };
    const { data, error } = input.intent === "assign"
      ? await client.rpc("assign_move_out_inspection", { ...params, p_inspector_id: input.inspectorId || null })
      : await client.rpc("record_assigned_inspection", { ...params, p_protocol: input.protocol });
    if (error?.code === "PT409") return { status: "error", message: "Kontrollera bokningen och eventuell förbesiktning. Ladda om för att se aktuella uppgifter." };
    if (error || data?.terminationId !== input.terminationId || data?.type !== input.type || typeof data?.version !== "number") {
      return { status: "error", message: "Ändringen kunde inte bekräftas. Kontrollera tilldelningen." };
    }
    revalidatePath("/admin/besiktningar");
    revalidatePath("/admin/uppsagningar");
    revalidatePath("/mina-sidor/avtal", "layout");
    return { status: "success", message: input.intent === "assign" ? "Tilldelningen är sparad." : "Protokollet är sparat." };
  } catch {
    return { status: "error", message: "Kontrollera din behörighet och försök igen." };
  }
}
