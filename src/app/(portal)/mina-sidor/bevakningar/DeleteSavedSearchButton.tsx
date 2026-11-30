"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

export function DeleteSavedSearchButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);

  const [error, setError] = useState(false);

  async function remove() {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError(false);
    try {
      const response = await fetch(`/api/auth/saved-searches?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      const result = await response.json().catch(() => null);
      if (!response.ok || typeof result?.data?.deleted !== "boolean") {
        setError(true);
        return;
      }
      router.refresh();
    } catch {
      setError(true);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <div className="min-w-0 space-y-1">
      <button
        type="button"
        onClick={remove}
        disabled={pending}
        className="btn-secondary w-full text-red-700 hover:bg-red-50"
      >
        {pending ? "Tar bort …" : "Ta bort"}
      </button>
      <div aria-live="polite" className="min-w-0 [overflow-wrap:anywhere]">{error && <p className="form-error">Bevakningen kunde inte tas bort. Försök igen.</p>}</div>
    </div>
  );
}
