"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type ViewingActionState = {
  status: "idle" | "success" | "error";
  message?: string;
  waitlisted?: boolean;
};

export async function viewingBookingAction(
  _prev: ViewingActionState,
  form: FormData,
): Promise<ViewingActionState> {
  const user = await getCurrentUser();
  if (!user?.personId) return { status: "error", message: "Logga in för att hantera en visning." };
  const parsed = z.object({
    intent: z.enum(["book", "cancel"]),
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { status: "error", message: "Visningen kunde inte identifieras." };
  const { intent, id } = parsed.data;
  const supabase = await createServerSupabaseClient();
  const { data, error } = intent === "book"
    ? await supabase.rpc("create_viewing_booking", { p_viewing_id: id, p_person_id: user.personId })
    : await supabase.rpc("cancel_viewing_booking", { p_booking_id: id, p_person_id: user.personId });

  if (error) return {
    status: "error",
    message: error.message.includes("viewing_attendee_overlap")
      ? "Du har redan en bokning eller köplats för en överlappande visning av samma objekt."
      : error.message.includes("viewing_closed")
      ? "Tiden kan inte bokas eller avbokas längre."
      : "Bokningen kunde inte uppdateras. Försök igen.",
  };

  const receipt = data as { bookingId?: unknown; status?: unknown } | null;
  if (!receipt || typeof receipt.bookingId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(receipt.bookingId) ||
      (intent === "cancel" ? receipt.bookingId !== id || receipt.status !== "CANCELLED" :
        !["BOOKED","WAITLISTED"].includes(String(receipt.status)))) {
    return { status: "error", message: "Visningens kvittens kunde inte bekräftas. Kontrollera Mina visningar innan du försöker igen." };
  }
  revalidatePath("/annons/[slug]", "page");
  revalidatePath("/mina-sidor");
  revalidatePath("/mina-sidor/visningar");
  revalidatePath("/mina-sidor/ansokningar", "layout");
  revalidatePath("/admin/ansokningar");
  return {
    status: "success",
    waitlisted: receipt.status === "WAITLISTED",
    message: intent === "cancel" ? "Visningen har avbokats."
      : data?.status === "WAITLISTED" ? "Du står nu på väntelistan." : "Visningen har bokats.",
  };
}
