"use server";

import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { markMyMessagesAndNotificationsRead, MESSAGE_PAGE_SIZE } from "@/lib/repositories/portal-records";

const itemIds = z.array(z.string().min(1).max(100)).max(MESSAGE_PAGE_SIZE);

export async function markDisplayedInboxItemsRead(messageIds: string[], notificationIds: string[]) {
  const user = await getCurrentUser();
  if (!user?.personId) return;
  await markMyMessagesAndNotificationsRead(
    user.personId, itemIds.parse(messageIds), itemIds.parse(notificationIds)
  );
}
