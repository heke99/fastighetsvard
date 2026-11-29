"use client";
import { useState } from "react";

export function ShareListing({ title, path }: { title: string; path: string }) {
  const [message, setMessage] = useState("");
  const [fallback, setFallback] = useState("");
  const [pending, setPending] = useState(false);
  async function share() {
    const url = new URL(path, window.location.origin).href;
    setPending(true); setMessage("");
    try {
      if (navigator.share) { await navigator.share({ title, url }); setMessage("Delningsdialogen har stängts."); }
      else if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(url); setMessage("Länken är kopierad."); }
      else { setFallback(url); setMessage("Markera och kopiera länken nedan."); }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) { setFallback(url); setMessage("Kopiera länken nedan för att dela annonsen."); }
    } finally { setPending(false); }
  }
  return <div className="space-y-2"><button type="button" className="btn-secondary" disabled={pending} onClick={share}>{pending ? "Öppnar delning …" : "Dela annons"}</button>{message && <p role="status" className="text-sm text-stone-600">{message}</p>}{fallback && <label className="block text-sm">Länk till annonsen<input value={fallback} readOnly className="input mt-1" onFocus={event => event.target.select()}/></label>}</div>;
}
