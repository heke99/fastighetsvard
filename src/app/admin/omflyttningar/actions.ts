"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission, requireStaff } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { AdminFormState } from "../actions";

const inputSchema = z.object({
  id: z.string().min(1).max(128),
  intent: z.enum(["claim", "plan", "confirm", "cancel"]),
  version: z.coerce.number().int().positive(),
  idempotencyKey: z.uuid(),
  oldContractId: z.string().max(128).optional(),
  approvedEndDate: z.string().optional(),
  reason: z.string().trim().max(1000).optional(),
  confirm: z.literal("1").optional(),
});

const errorMessages: Record<string, string> = {
  optimistic_lock_conflict: "Ärendet har ändrats. Hämta aktuella uppgifter innan du fortsätter.",
  new_contract_not_active: "Det nya avtalet måste vara signerat och aktiverat innan samordningen kan bekräftas.",
  old_contract_not_active: "Det gamla avtalet är inte längre aktivt. Kontrollera vilket avtal som ska samordnas.",
  transfer_responsible_required: "Ta ansvar för ärendet innan du bekräftar eller stänger det.",
  transfer_end_date_invalid: "Slutdatumet måste följa uppsägningstiden och täcka tiden fram till det nya avtalets start.",
  termination_after_fixed_end: "Uppsägningen ligger efter avtalets fasta slutdatum. Kontakta uthyraren för manuell bedömning.",
  termination_already_open: "Det gamla avtalet har redan en pågående uppsägning. Granska den innan du fortsätter.",
  person_not_party_to_both_contracts: "Den sökande måste vara hyresgäst eller medhyresgäst på båda avtalen.",
  transfer_contract_period_invalid: "Avtalens perioder medger inte den här omflyttningen. Granska avtalen.",
  transfer_case_not_pending: "Ärendet har redan behandlats. Hämta aktuella uppgifter.",
  transfer_contract_conflict: "Avtalen kan inte kopplas ihop. Kontrollera objekt och tidigare samordning.",
  transfer_plan_changed: "Samordningsplanen har ändrats. Granska och spara planen innan du bekräftar.",
};

export async function runInternalTransferAction(
  _previous: AdminFormState,
  form: FormData,
): Promise<AdminFormState> {
  try {
    await requireStaff();
    const user = await requirePermission("contracts", "update");
    const parsed = inputSchema.safeParse(Object.fromEntries(form));
    if (!parsed.success) return { status: "error", message: "Kontrollera ärendet och formulärets uppgifter." };
    const input = parsed.data;
    if (input.intent !== "claim" && input.confirm !== "1") {
      return { status: "error", message: "Bekräfta den valda åtgärden." };
    }
    if (input.intent === "cancel" && !input.reason) {
      return { status: "error", message: "Ange varför omflyttningen ska stängas." };
    }
    if (input.intent === "confirm" || input.intent === "plan") {
      const date = input.approvedEndDate ?? "";
      const parsedDate = new Date(date);
      if (!input.oldContractId || !/^\d{4}-\d{2}-\d{2}$/.test(date)
        || !Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
        return { status: "error", message: "Välj det gamla avtalet och ett giltigt slutdatum." };
      }
    }
    const client = await createServerSupabaseClient();
    const { data, error } = await client.rpc("run_admin_internal_transfer", {
      p_case_id: input.id,
      p_intent: input.intent,
      p_expected_version: input.version,
      p_old_contract_id: input.intent === "confirm" || input.intent === "plan" ? input.oldContractId : null,
      p_approved_end_date: input.intent === "confirm" || input.intent === "plan" ? input.approvedEndDate : null,
      p_reason: input.intent === "cancel" ? input.reason : null,
      p_idempotency_key: input.idempotencyKey,
    });
    if (error) {
      return { status: "error", message: Object.entries(errorMessages)
        .find(([code]) => error.message.includes(code))?.[1] ?? "Samordningen kunde inte genomföras. Granska ärendet och försök igen." };
    }
    const receipt = data as Record<string, unknown> | null;
    const expectedStatus = input.intent === "confirm" ? "CONFIRMED" : input.intent === "cancel" ? "CANCELLED" : "PENDING";
    if (!receipt || receipt.caseId !== input.id || receipt.status !== expectedStatus
      || receipt.responsibleUserId !== user.id || !Number.isInteger(receipt.version) || Number(receipt.version) < input.version
      || typeof receipt.newContractId !== "string" || !receipt.newContractId.trim()
      || (input.intent === "confirm" && (receipt.oldContractId !== input.oldContractId
        || typeof receipt.terminationId !== "string" || !receipt.terminationId.trim()
        || typeof receipt.newContractId !== "string" || !receipt.newContractId.trim()
        || typeof receipt.approvedEndDate !== "string" || receipt.approvedEndDate.slice(0, 10) !== input.approvedEndDate))
      || (input.intent === "plan" && (receipt.oldContractId !== input.oldContractId
        || typeof receipt.approvedEndDate !== "string" || receipt.approvedEndDate.slice(0, 10) !== input.approvedEndDate))) {
      return { status: "error", message: "Åtgärdens kvittens kunde inte bekräftas. Kontrollera ärendet innan du försöker igen." };
    }
    revalidatePath("/admin/omflyttningar");
    revalidatePath("/admin/uppsagningar");
    revalidatePath("/admin/avtal");
    revalidatePath("/admin/objekt");
    revalidatePath("/mina-sidor", "layout");
    return { status: "success", message: input.intent === "claim" ? "Du ansvarar nu för omflyttningen."
      : input.intent === "plan" ? "Samordningsplanen är sparad. Ingen uppsägning har skapats."
      : input.intent === "cancel" ? "Omflyttningsärendet stängdes. Avtalen har inte ändrats."
      : "Samordningen är bekräftad. Det gamla avtalet fortsätter gälla fram till den ordinarie avflyttningen." };
  } catch {
    return { status: "error", message: "Åtgärden kunde inte genomföras. Kontrollera din behörighet och försök igen." };
  }
}
