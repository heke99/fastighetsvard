"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type NotificationPreferenceState = { status: "idle" | "success" | "error"; message?: string; saved?: boolean };

export async function updateNotificationPreference(_previous: NotificationPreferenceState, form: FormData): Promise<NotificationPreferenceState> {
  const user = await getCurrentUser();
  if (!user?.personId || !user.organizationId) return { status: "error", message: "Logga in igen för att spara dina inställningar." };
  const expected = form.get("expectedEnabled");
  if (expected !== "true" && expected !== "false") return { status: "error", message: "Ladda om inställningarna och försök igen." };
  const value = form.get("optionalNotificationsEnabled");
  if (value !== "true" && value !== "false") return { status: "error", message: "Välj om du vill få frivilliga meddelanden." };
  try {
    const client = await createServerSupabaseClient();
    const { error } = await client.rpc("set_my_optional_notifications", { p_enabled: value === "true", p_expected: expected === "true" });
    if (error?.code === "PT409") return { status: "error", message: "Inställningen har ändrats. Ladda om sidan innan du väljer på nytt." };
    if (error) return { status: "error", message: "Inställningen kunde inte sparas. Ditt val finns kvar, försök igen." };
    revalidatePath("/mina-sidor/profil");
    return { status: "success", saved: value === "true", message: "Din meddelandeinställning är sparad." };
  } catch {
    return { status: "error", message: "Svaret uteblev. Ditt val finns kvar. Försök igen för att bekräfta sparningen." };
  }
}
