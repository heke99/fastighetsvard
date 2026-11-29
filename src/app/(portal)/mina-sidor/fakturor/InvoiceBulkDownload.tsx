"use client";

import { useRef, useState } from "react";

export function InvoiceBulkDownload({ children }: { children: React.ReactNode }) {
  const form = useRef<HTMLFormElement>(null);
  const [count, setCount] = useState(0), [pending, setPending] = useState(false), [message, setMessage] = useState(""), [failed, setFailed] = useState(false);
  async function download(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const ids = new FormData(event.currentTarget).getAll("invoiceId");
    if (!ids.length || ids.length > 10) { setFailed(true); setMessage("Välj mellan 1 och 10 fakturor med PDF."); return; }
    setPending(true); setMessage(""); setFailed(false);
    try {
      const response = await fetch("/api/auth/invoices/download", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }) });
      if (!response.ok) { const result = await response.json().catch(() => null); throw new Error(result?.error?.message ?? "Hämtningen misslyckades. Dina val finns kvar."); }
      const blob = await response.blob(), url = URL.createObjectURL(blob), link = document.createElement("a");
      link.href = url; link.download = "fakturor.zip"; document.body.append(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      setMessage(`Paketet med ${ids.length} fakturor har hämtats. Öppna fakturor.zip i dina nedladdningar.`);
    } catch (cause) { setFailed(true); setMessage(cause instanceof Error ? cause.message : "Anslutningen bröts. Dina val finns kvar. Försök igen."); }
    finally { setPending(false); }
  }
  return <form ref={form} onSubmit={event => void download(event)} onChange={() => setCount(form.current ? new FormData(form.current).getAll("invoiceId").length : 0)} className="min-w-0 space-y-3" aria-busy={pending}>
    <div className="flex flex-wrap items-center gap-3"><button type="submit" className="btn-secondary" disabled={pending || !count || count > 10}>{pending ? "Hämtar PDF-filer …" : `Ladda ner valda (${count})`}</button><p id="bulk-invoice-help" className="text-sm text-stone-600">Välj högst 10 fakturor på denna sida. PDF-filerna hämtas tillsammans i en zip-fil (högst 4 MB).</p></div>
    {count > 10 && <p role="alert" className="form-error">Välj högst 10 fakturor åt gången.</p>}
    {message && <p role={failed ? "alert" : "status"} className={failed ? "form-error" : "text-sm text-brand-800"}>{message}</p>}
    <fieldset disabled={pending} className="min-w-0"><legend className="sr-only">Välj fakturor för nedladdning</legend>{children}</fieldset>
  </form>;
}
