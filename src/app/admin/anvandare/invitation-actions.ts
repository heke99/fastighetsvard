"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { AdminFormState } from "../actions";
import { resendStaffActivation } from "@/lib/repositories/staff-invitations";

export async function resendStaffActivationAction(_previous: AdminFormState, form: FormData): Promise<AdminFormState> {
  const parsed = z.object({ userId: z.string().min(1).max(128), confirm: z.literal("yes") }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { status: "error", message: "Bekräfta att en ny aktiveringslänk ska skickas." };
  try {
    await resendStaffActivation(parsed.data.userId);
    revalidatePath("/admin/anvandare");
    return { status: "success", message: "En ny aktiveringslänk har lämnats till e-posttjänsten. Kontot aktiveras när mottagaren använder länken." };
  } catch (error) { return { status: "error", message: error instanceof Error ? error.message : "Aktiveringslänken kunde inte skickas." }; }
}
