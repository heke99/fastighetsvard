"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission, requireStaff } from "@/lib/auth";
import { parseStockholmDateTime } from "@/lib/stockholm-time";
import { moveChecklists } from "@/lib/move-checklists";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { AdminFormState } from "./actions";

const inputSchema = z.object({
  id: z.string().min(1).max(100),
  intent: z.enum(["move_in", "move_out", "confirm_termination"]),
  version: z.coerce.number().int().min(0),
});

export async function runMoveWorkflowAction(
  _previous: AdminFormState,
  form: FormData,
): Promise<AdminFormState> {
  try {
    await requireStaff();
    await requirePermission("contracts", "update");
  } catch {
    return { status: "error", message: "Behörighet saknas." };
  }

  const parsed = inputSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { status: "error", message: "Kontrollera vilket ärende som valts." };
  const { id, intent, version } = parsed.data;
  const keys = intent === "move_in" ? Object.keys(moveChecklists.move_in) : [];
  if (keys.some((key) => form.get(key) !== "1")) {
    return { status: "error", message: "Bekräfta alla punkter i checklistan." };
  }
  const checklist: Record<string, boolean | string> = Object.fromEntries(keys.map((key) => [key, true]));
  if (intent === "move_in" && (form.get("actualMoveInDate") || form.get("registrationReason"))) {
    const actualDay = z.iso.date().safeParse(form.get("actualMoveInDate"));
    const reason = z.string().trim().min(5).max(500).safeParse(form.get("registrationReason"));
    if (!actualDay.success || !reason.success || form.has("earlyMoveInReason")) {
      return { status: "error", message: "Ange både en giltig inflyttningsdag och orsak till efterregistrering." };
    }
    checklist.actualMoveInDate = actualDay.data;
    checklist.registrationReason = reason.data;
  }
  if (intent === "move_in" && form.has("earlyMoveInReason")) {
    const reason = z.string().trim().min(5).max(500).safeParse(form.get("earlyMoveInReason"));
    if (!reason.success) return { status: "error", message: "Dokumentera beslutet om tidigare tillträde." };
    checklist.earlyMoveInReason = reason.data;
  }
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("run_admin_move_workflow", {
    p_intent: intent, p_entity_id: id, p_version: version,
    p_checklist: checklist,
  });
  if (error) {
    const message =
      error.message.includes("invalid_move_in_registration") ? "Ange en tidigare dag inom avtalsperioden och en orsak till efterregistreringen."
      : error.message.includes("move_in_after_end") ? "Inflyttningen ligger efter sista hyresdagen. Kontrollera avtal och bokning."
      : error.message.includes("inspection_still_booked") ? "Hantera kvarstående besiktningstider innan du slutför avflyttningen."
      : error.message.includes("contract_end_date_not_reached") ? "Avflyttningen kan slutföras tidigast dagen efter sista hyresdagen."
      : error.message.includes("termination_after_fixed_end") ? "Uppsägningen ligger efter avtalets fasta slutdatum. Kontrollera datumen innan du fortsätter."
      : error.message.includes("move_out_checklist_incomplete") ? "Registrera alla moment i avflyttningschecklistan först."
      : error.message.includes("documented_early_move_in_required") ? "Tillträdesdagen har inte nåtts. Ladda om ärendet och dokumentera ett beslut om inflyttningen ska slutföras tidigare."
      : error.message.includes("optimistic_lock_conflict") ? "Ärendet har ändrats. Ladda om sidan och försök igen."
      : "Åtgärden kunde inte genomföras. Kontrollera ärendets status och försök igen.";
    return { status: "error", message };
  }
  const receipt = data as Record<string, unknown> | null;
  const receiptKey = intent === "move_in" ? "moveInId" : intent === "move_out" ? "moveOutId" : "terminationId";
  const allowedStatuses = intent === "confirm_termination" ? ["CONFIRMED","INSPECTION_BOOKED","COMPLETED"] : ["COMPLETED"];
  if (!receipt || receipt[receiptKey] !== id || !allowedStatuses.includes(String(receipt.status))) {
    return { status: "error", message: "Åtgärdens kvittens kunde inte bekräftas. Kontrollera ärendet innan du försöker igen." };
  }
  revalidatePath("/admin/avtal");
  revalidatePath("/admin/uppsagningar");
  revalidatePath("/admin/objekt");
  revalidatePath("/mina-sidor", "layout");
  return {
    status: "success",
    message: intent === "move_in" ? "Inflyttningen slutfördes."
      : intent === "move_out" ? "Avflyttningen slutfördes." : "Uppsägningen bekräftades.",
  };
}

/** Explicit cancellation of a pending request, with a version guard in the database. */
export async function cancelRequestedTerminationAction(_previous:AdminFormState,form:FormData):Promise<AdminFormState>{
  try {
    await requireStaff();
    await requirePermission("contracts","update");
    const parsed=z.object({id:z.string().min(1).max(100),version:z.coerce.number().int().min(0),reason:z.string().trim().min(1).max(500),confirm:z.literal("1")}).safeParse(Object.fromEntries(form));
    if(!parsed.success)return {status:"error",message:"Ange en anledning och bekräfta att begäran ska återtas."};
    const {id,version,reason}=parsed.data;
    const client=await createServerSupabaseClient();
    const {data,error}=await client.rpc("cancel_requested_contract_termination",{p_termination_id:id,p_expected_version:version,p_reason:reason});
    if(error)return {status:"error",message:"Begäran har ändrats eller kan inte återtas säkert. Kontrollera ärendet."};
    const receipt = data as { terminationId?: string; status?: string } | null;
    if (!receipt || receipt.terminationId !== id || receipt.status !== "CANCELLED") return {status:"error",message:"Återtagandet kunde inte bekräftas. Kontrollera aktuell uppsägning innan du försöker igen."};
    revalidatePath("/admin/uppsagningar");
    revalidatePath("/admin/avtal");
    revalidatePath("/admin/objekt");
    revalidatePath("/mina-sidor","layout");
    return {status:"success",message:"Uppsägningsbegäran återtogs."};
  }catch{return {status:"error",message:"Åtgärden kunde inte genomföras."};}
}


export async function confirmMoveInPlanAction(_previous: AdminFormState, form: FormData): Promise<AdminFormState> {
  try {
    await requireStaff();
    await requirePermission("contracts", "update");
    const plan = z.object({
      id: z.string().min(1).max(100),
      expectedUpdatedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?$/),
      meetingPlace: z.string().trim().min(1).max(200),
      nextStep: z.string().trim().min(1).max(500),
    }).safeParse(Object.fromEntries(form));
    const scheduledAt = parseStockholmDateTime(form.get("scheduledAt"));
    if (!plan.success || !scheduledAt) return { status: "error", message: "Ange tid, mötesplats och nästa steg." };
    const client = await createServerSupabaseClient();
    const { data, error } = await client.rpc("confirm_move_in_plan", {
      p_case_id: plan.data.id, p_expected_updated_at: plan.data.expectedUpdatedAt,
      p_scheduled_at: scheduledAt.toISOString(), p_meeting_place: plan.data.meetingPlace, p_next_step: plan.data.nextStep,
    });
    if (error?.code === "PT409") return { status: "error", message: "Inflyttningen har ändrats. Ladda om och granska den nya planen." };
    if (error?.code === "22023") return { status: "error", message: "Välj en framtida tid inom avtalets giltighetstid." };
    if (error || data?.moveInId !== plan.data.id) return { status: "error", message: "Inflyttningsplanen kunde inte bekräftas." };
    revalidatePath("/admin/avtal");
    revalidatePath("/mina-sidor/avtal", "layout");
    return { status: "success", message: "Inflyttningstiden är bekräftad och visas på Mina sidor." };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Inflyttningsplanen kunde inte bekräftas." };
  }
}

export async function recordMoveOutStepAction(_previous: AdminFormState, form: FormData): Promise<AdminFormState> {
  try {
    await requireStaff();
    await requirePermission("contracts", "update");
    const values = z.object({
      id: z.string().min(1).max(100),
      step: z.enum(["inspectionCompleted", "keysReturned", "meterReadingRecorded", "settlementReviewed"]),
      evidenceRef: z.string().trim().max(200),
      revision: z.union([z.uuid(), z.literal("")]),
      operationId: z.uuid(),
    }).safeParse(Object.fromEntries(form));
    if (!values.success) return { status: "error", message: "Kontrollera momentet och underlagsreferensen." };
    const { id, step, evidenceRef, revision, operationId } = values.data;
    const client = await createServerSupabaseClient();
    const { data, error } = await client.rpc("record_current_move_out_step", {
      p_move_out_id: id, p_step: step, p_evidence_ref: evidenceRef || null, p_expected_revision: revision || null,
      p_operation_id: operationId,
    });
    if (error?.code === "PT409") return { status: "error", message: "Momentet eller avflyttningen har ändrats. Ladda om och granska det sparade underlaget." };
    if (error || data?.moveOutId !== id || data.step !== step || typeof data.revision !== "string") {
      return { status: "error", message: "Momentet kunde inte bekräftas. Kontrollera det sparade underlaget." };
    }
    revalidatePath("/admin/uppsagningar");
    return { status: "success", message: "Avflyttningsmomentet är sparat." };
  } catch {
    return { status: "error", message: "Åtgärden kunde inte genomföras. Kontrollera din behörighet och försök igen." };
  }
}

export async function scheduleMoveOutInspectionAction(_previous: AdminFormState, form: FormData): Promise<AdminFormState> {
  try {
    await requireStaff();
    await requirePermission(form.get("assigned") === "1" ? "inspections" : "contracts", "update");
    const values = z.object({
      terminationId: z.string().min(1).max(100),
      version: z.coerce.number().int().min(0),
      type: z.enum(["PRE_MOVE_OUT", "FINAL"]),
      intent: z.enum(["book", "reschedule", "cancel"]),
      operationId: z.uuid(),
    }).safeParse(Object.fromEntries(form));
    if (!values.success) return { status: "error", message: "Kontrollera vilken besiktning som valts." };
    const input = values.data;
    const scheduledAt = input.intent === "cancel" ? null : parseStockholmDateTime(form.get("scheduledAt"));
    if (input.intent === "cancel" && form.get("confirmCancel") !== "yes") {
      return { status: "error", message: "Bekräfta att besiktningen ska avbokas." };
    }
    if (input.intent !== "cancel" && !scheduledAt) {
      return { status: "error", message: "Ange ett giltigt datum och klockslag." };
    }
    const client = await createServerSupabaseClient();
    const { data, error } = await client.rpc("schedule_current_move_out_inspection", {
      p_termination_id: input.terminationId, p_type: input.type, p_action: input.intent,
      p_scheduled_at: scheduledAt?.toISOString() ?? null, p_expected_version: input.version, p_operation_id: input.operationId,
    });
    if (error?.code === "PT409") return { status: "error", message: "Besiktningen eller uppsägningen har ändrats. Ladda om och granska den aktuella tiden." };
    if (error?.message === "inspection_order_invalid") return { status: "error", message: "Förbesiktningen måste ligga före slutbesiktningen. Kontrollera båda tiderna." };
    if (error?.code === "22023") return { status: "error", message: "Välj en giltig tid i framtiden." };
    if (error || data?.terminationId !== input.terminationId || data.type !== input.type || typeof data.version !== "number") {
      return { status: "error", message: "Bokningen kunde inte bekräftas. Kontrollera om ändringen sparats." };
    }
    revalidatePath("/admin/besiktningar");
    revalidatePath("/admin/uppsagningar");
    revalidatePath("/mina-sidor/avtal", "layout");
    return { status: "success", data: { nextOperationId: crypto.randomUUID() }, message: input.intent === "cancel" ? "Besiktningen är avbokad." : "Besiktningstiden är sparad." };
  } catch {
    return { status: "error", message: "Ändringen kunde inte genomföras. Kontrollera din behörighet och försök igen." };
  }
}
