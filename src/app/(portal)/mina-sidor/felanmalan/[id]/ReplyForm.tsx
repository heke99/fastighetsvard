"use client";

import { useActionState, useState } from "react";
import { replyToMyMaintenanceAction } from "./actions";

export function ReplyForm({ requestId, initialOperationId }: { requestId: string; initialOperationId: string }) {
  const [operationId] = useState(initialOperationId);
  const [state, action, pending] = useActionState(replyToMyMaintenanceAction, { status: "idle" });
  return (
    <form action={action} className="mt-4 space-y-2">
      <input type="hidden" name="requestId" value={requestId} />
      <input type="hidden" name="operationId" value={state.nextOperationId ?? operationId} />
      <label htmlFor="reply-body" className="label">Skriv till förvaltaren</label>
      <textarea id="reply-body" name="body" required maxLength={4000} rows={3} className="input" />
      {state.status === "error" && <p role="alert" className="form-error">{state.message}</p>}
      {state.status === "success" && <p role="status">{state.message}</p>}
      <button type="submit" className="btn-secondary" disabled={pending}>{pending ? "Skickar …" : "Skicka svar"}</button>
    </form>
  );
}
