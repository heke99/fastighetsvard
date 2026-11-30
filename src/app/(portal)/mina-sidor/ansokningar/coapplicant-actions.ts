"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type CoApplicantState = { status: "idle" | "error" | "success"; message?: string; code?: string };

export async function createCoApplicantInvite(_previous: CoApplicantState, form: FormData): Promise<CoApplicantState> {
  const email = z.string().trim().max(254).email().safeParse(form.get("email"));
  const id = form.get("applicationId");
  if (!email.success || typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) {
    return { status: "error", message: "Ange medsökandens e-postadress." };
  }
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("create_application_coapplicant_invite", {
    p_application_id: id, p_email: email.data,
  });
  if (error || typeof data !== "string" || !/^[a-f0-9]{64}$/.test(data)) {
    return { status: "error", message: "Inbjudan kunde inte skapas. Kontrollera adressen och att ansökan fortfarande tar emot medsökande." };
  }
  revalidatePath(`/mina-sidor/ansokningar/${encodeURIComponent(id)}`);
  return { status: "success", code: data };
}

export async function acceptCoApplicantInvite(_previous: CoApplicantState, form: FormData): Promise<CoApplicantState> {
  const token = form.get("token");
  if (form.get("confirm") !== "1" || typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token.trim())) {
    return { status: "error", message: "Ange inbjudningskoden och bekräfta att du vill bli medsökande." };
  }
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("accept_application_coapplicant_invite", { p_token: token.trim() });
  if (error || typeof data !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(data)) {
    return { status: "error", message: "Inbjudan kunde inte accepteras. Kontrollera koden och att du är inloggad med e-postadressen som inbjudan gäller." };
  }
  revalidatePath("/mina-sidor/ansokningar");
  revalidatePath(`/mina-sidor/ansokningar/${data}`);
  return { status: "success", message: "Du har lagts till som medsökande." };
}
