"use client";

import { useEffect } from "react";
import { markDisplayedInboxItemsRead } from "./actions";

export function InboxReadReceipt({ messageIds, notificationIds }: {
  messageIds: string[];
  notificationIds: string[];
}) {
  useEffect(() => {
    if (messageIds.length || notificationIds.length) {
      void markDisplayedInboxItemsRead(messageIds, notificationIds).catch(() => {
        // Leave the read status unchanged when the network is unavailable.
      });
    }
  }, [messageIds, notificationIds]);
  return null;
}
