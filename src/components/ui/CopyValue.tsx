"use client";

import { useState } from "react";

export function CopyValue({ value, label }: { value: string; label: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "error">("idle");
  async function copy() {
    setStatus("idle");
    try {
      await navigator.clipboard.writeText(value);
      setStatus("copied");
    } catch {
      setStatus("error");
    }
  }
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-2 font-sans">
      <button type="button" className="btn-secondary px-3" onClick={copy} aria-label={`Kopiera ${label}`}>Kopiera</button>
      <span role="status" className="text-xs text-stone-700">
        {status === "copied" ? "Kopierat" : status === "error" ? "Kunde inte kopiera. Markera värdet och kopiera manuellt." : ""}
      </span>
    </span>
  );
}
