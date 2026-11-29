"use server";

import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { getAppUrl } from "@/lib/app-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type EmailChangeState = { status: "idle" | "error" | "success"; message?: string; fieldError?: string };
export async function requestEmailChange(_previous: EmailChangeState, form: FormData): Promise<EmailChangeState> {
  const user = await getCurrentUser();
  if (!user?.personId || !user.organizationId) return { status: "error", message: "Logga in igen för att byta e-postadress." };
  const parsed = z.string().trim().toLowerCase().email("Ange en giltig e-postadress.").max(320, "E-postadressen är för lång.").safeParse(form.get("newEmail"));
  if (!parsed.success) return { status: "error", message: "Kontrollera den nya e-postadressen.", fieldError: parsed.error.issues[0].message };
  if (parsed.data === user.email.toLowerCase()) return { status: "error", fieldError: "Det här är redan din e-postadress." };
  const rate = await createAdminClient().rpc("consume_rate_limit", { p_scope: "profile_email_change", p_subject: user.id, p_limit: 3, p_window_seconds: 3600 });
  if (rate.error || !rate.data?.allowed) return { status: "error", message: "Det går inte att begära fler adressbyten just nu. Vänta en stund och försök igen." };
  const client = await createServerSupabaseClient();
  const { error } = await client.auth.updateUser({ email: parsed.data }, { emailRedirectTo: `${getAppUrl()}/mina-sidor/profil` });
  if (error) return { status: "error", message: "Adressbytet kunde inte påbörjas. Kontrollera adressen och försök igen. Din befintliga adress gäller tills bytet är bekräftat." };
  return { status: "success", message: "Begäran är registrerad. Följ bekräftelselänkarna i e-posten. Om båda adresserna behöver bekräftas måste du öppna båda länkarna. Den befintliga adressen gäller tills verifieringen är klar." };
}
