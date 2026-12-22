"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { replyToMyMaintenanceAction, type ReplyFormState } from "./actions";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";
import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";

export function ReplyForm({ requestId, initialOperationId, canRequestFollowUp }: { canRequestFollowUp?: boolean; requestId: string; initialOperationId: string }) {
  const [operationId] = useState(initialOperationId);
  const [followUp, setFollowUp] = useState(false);
  const [body, setBody] = useState("");
  const feedback = useRef<HTMLParagraphElement>(null);
  const [state, action, pending] = useActionState(async (previous: ReplyFormState, data: FormData): Promise<ReplyFormState> => {
    try {
      const result = await replyToMyMaintenanceAction(previous, data);
      if (result.status === "success") { setBody(""); setFollowUp(false); }
      return result;
    } catch {
      return { status: "error", nextOperationId: previous.nextOperationId, message: "Svaret uteblev. Texten finns kvar. Försök igen; samma meddelande skickas inte dubbelt." };
    }
  }, { status: "idle" });
  useEffect(() => { if (state.status === "error") feedback.current?.focus(); }, [state]);
  return (
    <form ref={preserveControlledForm} action={action} aria-busy={pending} className="mt-4 space-y-2">
      <UnsavedChangesGuard dirty={Boolean(body)} busy={pending} />
      <input type="hidden" name="requestId" value={requestId} />
      <input type="hidden" name="operationId" value={state.nextOperationId ?? operationId} />
      {canRequestFollowUp && <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="h-5 w-5" name="followUp" value="1" disabled={pending} checked={followUp} onChange={event => setFollowUp(event.target.checked)} />Problemet kvarstår. Jag vill begära återöppning.</label>}
      <label htmlFor="reply-body" className="label">Skriv till förvaltaren</label>
      <textarea id="reply-body" name="body" required maxLength={4000} rows={3} aria-invalid={state.status === "error"} aria-describedby={state.status === "error" ? "reply-error" : undefined} disabled={pending} value={body} onChange={event => setBody(event.target.value)} className="input" />
      {state.status === "error" && <p id="reply-error" ref={feedback} tabIndex={-1} role="alert" className="form-error">{state.message}</p>}
      <SessionRecoveryNotice message={state.message} />
      {state.status === "success" && <p role="status">{state.message}</p>}
      <button type="submit" className="btn-secondary" disabled={pending || !body.trim()}>{pending ? "Skickar …" : canRequestFollowUp && followUp ? "Begär återöppning" : "Skicka svar"}</button>
    </form>
  );
}
