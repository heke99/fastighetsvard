"use client";

import Link from "next/link";
import { useRef, useState } from "react";

export function SaveSearchButton({ criteria, initiallySaved = false }: { criteria: Record<string, string>; initiallySaved?: boolean }) {
  const [saved, setSaved] = useState(initiallySaved);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestInFlight = useRef(false);

  async function save() {
    if (requestInFlight.current || saved) return;
    requestInFlight.current = true;
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/saved-searches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `Sökning ${new Date().toLocaleDateString("sv-SE")}`,
          criteria,
        }),
      });
      if (!response.ok) throw new Error();
      setSaved(true);
    } catch {
      setError("Kunde inte spara sökningen. Försök igen.");
    } finally {
      requestInFlight.current = false;
      setPending(false);
    }
  }

  return (
    <div className="mt-3">
      <button type="button" onClick={save} disabled={saved || pending} className="btn-secondary w-full">
        {saved ? "Sökningen är sparad" : pending ? "Sparar sökningen …" : "Spara sökning"}
      </button>
      {error && <p role="alert" className="form-error">{error}</p>}
      {saved && (
        <p role="status" className="mt-1.5 text-sm text-stone-600">
          Öppna sökningen igen från <Link href="/mina-sidor/bevakningar" className="underline">Sparade sökningar</Link>.
        </p>
      )}
    </div>
  );
}
