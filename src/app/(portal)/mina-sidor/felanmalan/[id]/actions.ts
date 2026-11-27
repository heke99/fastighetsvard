"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { addSharedMaintenanceReply } from "@/lib/repositories/maintenance-comments";

export type ReplyFormState = { status: "idle" | "error" | "success"; message?: string };

export async function replyToMyMaintenanceAction(
  _previous: ReplyFormState,
  form: FormData,
): Promise<ReplyFormState> {
  const user = await getCurrentUser();
  if (!user?.organizationId || !user.personId) {
    return { status: "error", message: "Logga in för att svara." };
  }
  const requestId = z.string().min(1).max(100).safeParse(form.get("requestId"));
  const body = z.string().trim().min(1).max(4000).safeParse(form.get("body"));
  if (!requestId.success || !body.success) {
    return { status: "error", message: "Skriv ett svar på högst 4 000 tecken." };
  }
  try {
    await addSharedMaintenanceReply({
      organizationId: user.organizationId,
      personId: user.personId,
      actorUserId: user.id,
      requestId: requestId.data,
      authorName: user.person
        ? `${user.person.firstName} ${user.person.lastName}`.trim() || "Hyresgäst"
        : "Hyresgäst",
      body: body.data,
    });
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Svaret kunde inte sparas." };
  }
  revalidatePath(`/mina-sidor/felanmalan/${encodeURIComponent(requestId.data)}`);
  revalidatePath("/admin/felanmalan");
  return { status: "success", message: "Meddelandet skickades." };
}
