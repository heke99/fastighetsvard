"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { withdrawRentalApplication } from "@/lib/repositories/rental-operations";
import { respondToOffer } from "@/lib/services/applications";

export interface OfferFormState {
  status: "idle" | "error" | "success";
  message?: string;
  requestId?: string;
}

export async function respondToOfferAction(
  _prev: OfferFormState,
  formData: FormData
): Promise<OfferFormState> {
  const user = await getCurrentUser();
  if (!user?.personId || !user.organizationId) {
    return { status: "error", message: "Inloggning krävs." };
  }
  const offerId = String(formData.get("offerId") ?? "");
  const response = formData.get("response");
  if (response !== "accept" && response !== "decline") {
    return { status: "error", message: "Välj om du vill acceptera eller tacka nej till erbjudandet." };
  }
  if (!offerId || offerId.length > 128) return { status: "error", message: "Erbjudandet saknas." };
  const accept = response === "accept";
  const idempotencyKey = String(formData.get("idempotencyKey") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(idempotencyKey)) {
    return { status: "error", message: "Begäran saknar giltig idempotensnyckel. Ladda om sidan." };
  }

  try {
    const result = await respondToOffer(user.organizationId, offerId, user.personId, accept, {
      actorUserId: user.id,
      idempotencyKey,
    });
    revalidatePath("/mina-sidor/ansokningar");
    if (accept) {
      return {
        status: "success",
        message: result.internalTransferPending
          ? "Grattis! Det nya avtalet har skapats för signering. Ditt nuvarande avtal är fortfarande aktivt och samordnas först när det nya avtalet blivit bindande."
          : "Grattis! Ett avtal har skapats och skickats till dig för signering. Gå till Mina avtal för att signera.",
      };
    }
    return { status: "success", message: "Du har tackat nej till erbjudandet." };
  } catch (e) {
    return { status: "error", message: e instanceof Error ? e.message : "Kunde inte besvara erbjudandet." };
  }
}


function parseViewing(raw: string): unknown {
  try { return JSON.parse(raw); } catch { return null; }
}

const reviewedViewing = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
  status: z.enum(["BOOKED","WAITLISTED"]),
  version: z.number().int().nonnegative(),
}).strict();

export async function withdrawApplicationAction(
  _prev: OfferFormState,
  formData: FormData
): Promise<OfferFormState> {
  const user = await getCurrentUser();
  if (!user?.personId || !user.organizationId) {
    return { status: "error", message: "Inloggning krävs." };
  }
  const applicationId = formData.get("applicationId");
  if (typeof applicationId !== "string" || !applicationId) {
    return { status: "error", message: "Ansökan saknas." };
  }

  const operation = z.uuid().safeParse(formData.get("operationId"));
  if (!operation.success) return { status: "error", message: "Öppna ansökan igen och bekräfta återkallelsen." };
  const decisions: Parameters<typeof withdrawRentalApplication>[3] = [];
  for (const raw of formData.getAll("viewing")) {
    const meta = reviewedViewing.safeParse(typeof raw === "string" ? parseViewing(raw) : null);
    if (!meta.success) return { status: "error", message: "Ladda om ansökan och granska visningarna igen." };
    const choices = formData.getAll(`choice-${meta.data.id}`);
    const value = z.enum(["keep","cancel"]).safeParse(choices[0]);
    if (choices.length !== 1 || !value.success) return { status: "error", message: "Välj om du vill behålla eller lämna varje plats." };
    decisions.push({ ...meta.data, choice: value.data });
  }

  try {
    await withdrawRentalApplication(applicationId, user.personId, operation.data, decisions);
    revalidatePath("/mina-sidor/visningar");
    revalidatePath("/mina-sidor");
    revalidatePath("/annons/[slug]", "page");
    revalidatePath("/admin/visningar");
    revalidatePath("/admin/ansokningar", "layout");
    revalidatePath("/mina-sidor/ansokningar");
    revalidatePath(`/mina-sidor/ansokningar/${applicationId}`);
    return { status: "success", message: "Din ansökan har återkallats." };
  } catch (error) {
    return {
      status: "error",
      message: error instanceof Error ? error.message : "Kunde inte återkalla ansökan.",
    };
  }
}

export async function submitApplicationSupplementAction(
  _prev: OfferFormState,
  formData: FormData
): Promise<OfferFormState> {
  const user = await getCurrentUser();
  if (!user?.personId || !user.organizationId) return { status: "error", message: "Inloggning krävs." };

  const applicationId = formData.get("applicationId");
  const requestId = formData.get("requestId");
  if (typeof requestId !== "string" || !requestId) return { status: "error", message: "Öppna den aktuella frågan innan du svarar." };
  const answer = formData.get("answer");
  if (typeof applicationId !== "string" || typeof answer !== "string" || !answer.trim() || answer.length > 4000) {
    return { status: "error", message: "Skriv ett svar på högst 4 000 tecken." };
  }
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("submit_application_supplement", {
    p_request_id: requestId,
    p_application_id: applicationId,
    p_answer: answer.trim(),
  });
  if (error?.code === "PT409") {
    revalidatePath(`/mina-sidor/ansokningar/${applicationId}`);
    return { status: "error", message: "Frågan har ändrats. Granska den aktuella frågan innan du svarar." };
  }
  if (error || data?.requestId !== requestId || !data?.replyId) return { status: "error", message: "Kompletteringen kunde inte sparas. Kontrollera ärendets status och försök igen." };

  revalidatePath("/mina-sidor/ansokningar");
  revalidatePath(`/mina-sidor/ansokningar/${applicationId}`);
  revalidatePath(`/admin/ansokningar/${applicationId}`);
  return { status: "success", requestId, message: "Kompletteringen är inskickad." };
}
