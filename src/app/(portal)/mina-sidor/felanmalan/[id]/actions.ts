"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { addSharedMaintenanceReply } from "@/lib/repositories/maintenance-comments";

export type ReplyFormState = { status: "idle" | "error" | "success"; message?: string; nextOperationId?: string };

export async function replyToMyMaintenanceAction(
  _previous: ReplyFormState,
  form: FormData,
): Promise<ReplyFormState> {
  const user = await getCurrentUser();
  if (!user?.organizationId || !user.personId) {
    return { nextOperationId: _previous.nextOperationId, status: "error", message: "Logga in för att svara." };
  }
  const requestFollowUp = form.get("followUp") === "1";
  if (requestFollowUp && process.env.MAINTENANCE_FOLLOW_UP_ENABLED !== "true") {
    return { nextOperationId: _previous.nextOperationId, status: "error", message: "Det går inte att begära återöppning just nu. Kontakta förvaltaren." };
  }
  const requestId = z.string().min(1).max(100).safeParse(form.get("requestId"));
  const body = z.string().trim().min(1).max(4000).safeParse(form.get("body"));
  const operation = z.string().uuid().safeParse(form.get("operationId"));
  if (!requestId.success || !body.success || !operation.success) {
    return { nextOperationId: _previous.nextOperationId, status: "error", message: "Skriv ett svar på högst 4 000 tecken." };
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
      operationId: operation.data,
      ...(requestFollowUp ? { requestFollowUp: true } : {}),
    });
  } catch (error) {
    return { nextOperationId: _previous.nextOperationId, status: "error", message: error instanceof Error ? error.message : "Svaret kunde inte sparas." };
  }
  revalidatePath(`/mina-sidor/felanmalan/${encodeURIComponent(requestId.data)}`);
  revalidatePath("/admin/felanmalan");
  return { status: "success", message: requestFollowUp ? "Din begäran om återöppning har registrerats i förvaltarens kö." : "Meddelandet skickades.", nextOperationId: randomUUID() };
}
