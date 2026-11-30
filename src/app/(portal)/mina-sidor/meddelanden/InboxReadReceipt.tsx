"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { InboxKind } from "@/lib/repositories/portal-inbox";
import { markDisplayedInboxItemsRead } from "./actions";

/** Mounted on an opened item, never on the inbox list or a prefetched server response. */
export function InboxReadReceipt({ itemId, kind, unread }: { itemId: string; kind: InboxKind; unread: boolean }) {
  const router = useRouter();
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const inFlight = useRef(false);
  const completed = useRef(false);
  const markRead = useCallback(async () => {
    if (inFlight.current || completed.current) return;
    inFlight.current = true;
    setStatus("saving");
    try {
      await markDisplayedInboxItemsRead(kind === "message" ? [itemId] : [], kind === "notification" ? [itemId] : []);
      completed.current = true;
      setStatus("saved");
      router.refresh();
    } catch {
      setStatus("error");
    } finally { inFlight.current = false; }
  }, [itemId, kind, router]);
  useEffect(() => { if (unread) void markRead(); }, [unread, markRead]);
  if (status === "error") return <div role="alert" className="rounded-lg bg-orange-50 p-3 text-sm text-orange-900"><p>Meddelandet kunde inte markeras som läst. Det ligger kvar som oläst.</p><button type="button" className="btn-secondary mt-2" onClick={() => void markRead()}>Försök igen</button></div>;
  return <p role="status" className="text-sm text-stone-600">{unread && (status === "idle" || status === "saving") ? "Markerar som läst …" : "Läst"}</p>;
}
