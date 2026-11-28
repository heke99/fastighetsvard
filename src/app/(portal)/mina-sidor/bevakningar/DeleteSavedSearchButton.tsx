"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function DeleteSavedSearchButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  const [error, setError] = useState(false);

  async function remove() {
    setPending(true);
    setError(false);
    try {
      const response = await fetch(`/api/auth/saved-searches?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!response.ok) {
        setError(true);
        return;
      }
      router.refresh();
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={remove}
        disabled={pending}
        className="btn-secondary shrink-0 text-red-700 hover:bg-red-50"
      >
        {pending ? "Tar bort …" : "Ta bort"}
      </button>
      {error && <p role="alert" className="form-error basis-full min-w-0 break-words">Bevakningen kunde inte tas bort. Försök igen.</p>}
    </>
  );
}
