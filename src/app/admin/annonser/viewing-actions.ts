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
