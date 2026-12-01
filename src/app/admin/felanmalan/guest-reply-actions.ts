"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { AdminFormState } from "@/app/admin/actions";

export async function replyToGuestMaintenance(previous: AdminFormState, form: FormData): Promise<AdminFormState> {
  const user = await getCurrentUser();
  if (!user?.organizationId || !hasPermission(user.permissions, "maintenance", "update")) {
    return { status: "error", message: "Behörighet saknas." };
  }
  const reply = z.object({
    requestId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
    operationId: z.string().uuid(),
    body: z.string().trim().min(1).max(4000),
  }).safeParse(Object.fromEntries(form));
  if (!reply.success) return { status: "error", message: "Skriv ett svar på högst 4 000 tecken.", data: previous.data };

  const { requestId, operationId, body } = reply.data;
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("queue_guest_maintenance_reply", {
    p_request_id: requestId, p_body: body, p_operation_id: operationId,
  });
  if (error || typeof data?.id !== "string" || data.queued !== true) {
    return { status: "error", message: error?.code === "23505"
      ? "Samma utskick har redan sparats med annat innehåll. Läs ärendets meddelanden innan du försöker igen."
      : "Svaret kunde inte bekräftas. Kontrollera ärendet eller försök igen med samma svar.", data: previous.data };
  }
  revalidatePath("/admin/felanmalan");
  return { status: "success", message: "Svaret är sparat och väntar på att skickas via e-post.", data: { nextOperationId: randomUUID() } };
}
