"use client";

import { useActionState } from "react";
import { viewingBookingAction } from "@/app/(portal)/mina-sidor/visningar/actions";

export function ViewingBookingForm({ id, intent }: { id: string; intent: "book" | "cancel" }) {
  const [state, action, pending] = useActionState(viewingBookingAction, { status: "idle" });
  return (
    <form action={action} className="max-w-56 space-y-1 text-sm">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="intent" value={intent} />
      <button type="submit" disabled={pending} className="btn-secondary">
        {pending ? "Sparar …" : intent === "book" ? "Boka visning" : "Avboka"}
      </button>
      {state.status === "error" && <p role="alert" className="form-error">{state.message}</p>}
      {state.status === "success" && <p role="status">{state.message}</p>}
    </form>
  );
}
