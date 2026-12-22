"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireOperationalPermission, requireStaff } from "@/lib/auth";
import { parseStockholmDateTime } from "@/lib/stockholm-time";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { AdminFormState } from "../actions";

const schema = z.object({
  listingId: z.string().min(1).max(100),
  kind: z.enum(["INDIVIDUAL", "GROUP", "DIGITAL", "SELF_SERVICE"]),
  startsAt: z.string().min(1),
  endsAt: z.string().min(1),
  capacity: z.coerce.number().int().min(1).max(500),
  location: z.string().trim().max(200),
});

export async function scheduleViewingAction(
  _previous: AdminFormState,
  form: FormData,
): Promise<AdminFormState> {
  try {
    await requireStaff();
    await requireOperationalPermission("listings", "update");
  } catch {
    return { status: "error", message: "Behörighet saknas." };
  }
  const input = schema.safeParse(Object.fromEntries(form));
  if (!input.success) return { status: "error", message: "Fyll i datum, tider och antal platser." };
  const { listingId, kind, startsAt, endsAt, capacity, location } = input.data;
  let start: Date | undefined;
  let end: Date | undefined;
  try {
    start = parseStockholmDateTime(startsAt);
    end = parseStockholmDateTime(endsAt);
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Kontrollera klockslagen." };
  }
  if (!start || !end || start.getTime() <= Date.now() || end <= start) {
    return { status: "error", message: "Välj en framtida visning med sluttid efter starttiden." };
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("schedule_listing_viewing", {
    p_listing_id: listingId,
    p_kind: kind,
    p_starts_at: start.toISOString(),
    p_ends_at: end.toISOString(),
    p_capacity: capacity,
    p_location: location || null,
  });
  if (error) return { status: "error", message: "Visningen kunde inte sparas. Kontrollera annonsens status." };
  revalidatePath("/annons/[slug]", "page");
  revalidatePath("/admin/annonser");
  revalidatePath("/admin/visningar");
  return { status: "success", message: "Visningstiden sparades." };
}


const changeSchema = z.object({
  viewingId: z.string().min(1).max(128),
  listingId: z.string().min(1).max(128),
  expectedVersion: z.coerce.number().int().nonnegative(),
  operationId: z.uuid(),
  operation: z.enum(["reschedule", "cancel"]),
  reason: z.string().trim().min(1).max(500),
  startsAt: z.string().optional(),
  endsAt: z.string().optional(),
  location: z.string().trim().max(200).optional(),
});

export async function changeViewingScheduleAction(
  _previous: AdminFormState, form: FormData,
): Promise<AdminFormState> {
  try {
    await requireStaff();
    await requireOperationalPermission("listings", "update");
    const parsed = changeSchema.safeParse(Object.fromEntries(form));
    if (!parsed.success) return { status: "error", message: "Kontrollera uppgifterna och ange en orsak." };
    const input = parsed.data;
    const start = input.operation === "reschedule" ? parseStockholmDateTime(input.startsAt ?? null) : undefined;
    const end = input.operation === "reschedule" ? parseStockholmDateTime(input.endsAt ?? null) : undefined;
    if (input.operation === "reschedule" && (!start || !end || end <= start || start.getTime() <= Date.now())) {
      return { status: "error", message: "Välj en framtida starttid och en senare sluttid." };
    }
    const client = await createServerSupabaseClient();
    const { data, error } = await client.rpc("change_listing_viewing_schedule", {
      p_viewing_id: input.viewingId, p_listing_id: input.listingId, p_expected_version: input.expectedVersion,
      p_operation_id: input.operationId, p_action: input.operation, p_reason: input.reason,
      p_starts_at: start?.toISOString() ?? null, p_ends_at: end?.toISOString() ?? null, p_location: input.location || null,
    });
    if (error?.message === "viewing_attendee_overlap") return { status: "error", message: "En deltagare är redan bokad eller står i kö till en överlappande visning för samma annons. Välj en annan tid." };
    if (error?.code === "PT409") return { status: "error", message: "Visningstiden har ändrats. Hämta aktuell tid innan du försöker igen." };
    if (error || data?.viewingId !== input.viewingId) return { status: "error", message: "Visningsändringen kunde inte bekräftas. Kontrollera aktuell tid och försök igen med samma uppgifter." };
    revalidatePath("/admin/visningar");
    revalidatePath("/admin/annonser");
    revalidatePath("/annons/[slug]", "page");
    revalidatePath("/mina-sidor/visningar");
    return { status: "success", message: input.operation === "cancel" ? "Visningen ställdes in." : "Visningen bokades om." };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Visningen kunde inte ändras." };
  }
}
