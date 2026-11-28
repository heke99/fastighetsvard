"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { markMyMessagesAndNotificationsRead, MESSAGE_PAGE_SIZE } from "@/lib/repositories/portal-records";

const itemIds = z.array(z.string().min(1).max(100)).max(MESSAGE_PAGE_SIZE);

export async function markDisplayedInboxItemsRead(messageIds: string[], notificationIds: string[]) {
  const user = await getCurrentUser();
  if (!user?.personId) throw new Error("Logga in igen för att markera meddelandet som läst.");
  await markMyMessagesAndNotificationsRead(
    user.personId, itemIds.parse(messageIds), itemIds.parse(notificationIds)
  );
  revalidatePath("/mina-sidor/meddelanden");
  revalidatePath("/mina-sidor", "layout");
}
