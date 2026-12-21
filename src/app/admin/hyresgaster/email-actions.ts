"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { AdminFormState } from "../actions";
import { requirePermission } from "@/lib/auth";
import { getAdminPersonDetail } from "@/lib/repositories/admin-records";
import { confirmMissingTenantEmail } from "@/lib/repositories/tenant-operations";

export async function confirmTenantEmailAction(_previous: AdminFormState, data: FormData): Promise<AdminFormState> {
  const parsed = z.object({
    personId: z.string().min(1).max(128),
    email: z.string().trim().toLowerCase().max(254).email(),
    confirmed: z.literal("yes"),
  }).safeParse(Object.fromEntries(data));
  if (!parsed.success) return { status: "error", message: "Ange en giltig e-postadress och bekräfta att den hör till hyresgästen." };
  const { personId, email } = parsed.data;
  try {
    const actor = await requirePermission("persons", "update");
    const detail = await getAdminPersonDetail(personId);
    if (!actor.organizationId || !detail?.person || detail.account || detail.person.protectedIdentity ||
        !await confirmMissingTenantEmail(actor.organizationId, actor.id, personId, email)) {
      return { status: "error", message: "Adressen kunde inte läggas till. Kontrollera person, konto och tidigare inbjudningar." };
    }
    revalidatePath("/admin/hyresgaster");
    revalidatePath("/admin/hyresgaster/" + encodeURIComponent(personId));
    return { status: "success", message: "Adressen är sparad. Ingen inbjudan har skickats." };
  } catch {
    return { status: "error", message: "Sparningen kunde inte bekräftas. Kontrollera personkort och behörighet." };
  }
}
