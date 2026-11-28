"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { API_SCOPES } from "@/lib/permissions";
import { apiScopeLabel } from "@/lib/settings-navigation";
import { CopyValue } from "@/components/ui/CopyValue";
import { createApiKeyAction, type AdminFormState } from "../actions";

export function ApiKeyCreateForm() {
  const [selected, setSelected] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [allowedIps, setAllowedIps] = useState("");
  const feedback = useRef<HTMLDivElement>(null);
  const [state, action, pending] = useActionState(async (previous: AdminFormState, data: FormData): Promise<AdminFormState> => {
    try { return await createApiKeyAction(previous, data); }
    catch { return { status: "error", message: "Nyckeln kunde inte skapas. Kontrollera anslutningen och försök igen." }; }
  }, { status: "idle" } as AdminFormState);
  useEffect(() => { if (state.status !== "idle") feedback.current?.focus(); }, [state]);

  if (state.status === "success" && state.data?.key) return <div ref={feedback} tabIndex={-1} className="space-y-4">
    <p role="status" className="rounded-lg bg-brand-50 p-3 font-medium text-brand-800">API-nyckeln har skapats. Kopiera den nu – den visas bara en gång.</p>
    <code className="block break-all rounded-lg border border-stone-200 bg-stone-50 p-4 font-mono text-sm">{String(state.data.key)}</code>
    <CopyValue value={String(state.data.key)} label="API-nyckel" />
    <p className="text-sm text-stone-600">Spara nyckeln i integrationens säkra inställningar innan du lämnar sidan.</p>
    <Link href="/admin/api-nycklar" className="btn-secondary">Till API-nycklar</Link>
  </div>;

  return <form action={action} aria-busy={pending} className="space-y-4">
    {state.status === "error" && <div ref={feedback} tabIndex={-1} role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{state.message}</div>}
    <fieldset disabled={pending} className="space-y-4 disabled:opacity-70"><legend className="sr-only">Skapa en integrationsnyckel</legend>
      <div><label htmlFor="key-name" className="label">Namn</label><input id="key-name" name="name" required maxLength={200} value={name} onChange={event => setName(event.target.value)} className="input" placeholder="Till exempel bokföringsintegration" /></div>
      <div><label htmlFor="allowedIps" className="label">Tillåtna IP-adresser (valfritt)</label><input id="allowedIps" name="allowedIps" className="input" placeholder="203.0.113.10, 203.0.113.11" maxLength={2000} value={allowedIps} onChange={event => setAllowedIps(event.target.value)} /><p className="mt-1 text-sm text-stone-600">Separera adresser med kommatecken. Tomt fält tillåter anrop från alla IP-adresser.</p></div>
      <fieldset className="space-y-3"><legend className="font-semibold">Behörigheter för integrationen</legend>
        <p className="text-sm text-stone-600">Välj de funktioner integrationen behöver. {selected.length} behörigheter valda.</p>
        <input type="hidden" name="scopes" value={selected.join(",")} />
        <div className="grid gap-2 sm:grid-cols-2">{API_SCOPES.map(scope => <label key={scope} className="flex min-h-11 items-center gap-3 rounded-lg border border-stone-200 p-3 text-sm"><input type="checkbox" checked={selected.includes(scope)} onChange={() => setSelected(current => current.includes(scope) ? current.filter(value => value !== scope) : [...current, scope])} className="h-5 w-5" /><span>{apiScopeLabel(scope)}<code className="mt-0.5 block text-xs text-stone-500">{scope}</code></span></label>)}</div>
      </fieldset>
      <button type="submit" disabled={!selected.length} className="btn-primary">{pending ? "Skapar nyckel …" : "Skapa nyckel"}</button>
      {!selected.length && <p className="text-sm text-stone-600">Välj minst en behörighet för att skapa nyckeln.</p>}
    </fieldset>
  </form>;
}
