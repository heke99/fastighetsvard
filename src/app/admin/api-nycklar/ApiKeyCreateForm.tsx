"use client";

import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";

import { preserveControlledForm } from "@/lib/preserve-controlled-form";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { apiScopeLabel } from "@/lib/settings-navigation";
import { API_SCOPE_GROUPS, apiKeyIpError } from "@/lib/api-key-form";
import { CopyValue } from "@/components/ui/CopyValue";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";
import { createApiKeyAction, type AdminFormState } from "../actions";

export function ApiKeyCreateForm() {
  const [selected, setSelected] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [allowedIps, setAllowedIps] = useState([{ id: 1, value: "" }]);
  const nextIpId = useRef(2);
  const ipErrors = allowedIps.map(ip => apiKeyIpError(ip.value));
  const [dirty, setDirty] = useState(false);
  const feedback = useRef<HTMLDivElement>(null);
  const [state, action, pending] = useActionState(async (previous: AdminFormState, data: FormData): Promise<AdminFormState> => {
    try { const result = await createApiKeyAction(previous, data); if (result.status === "success") setDirty(false); return result; }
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

  return <form ref={preserveControlledForm} onInputCapture={() => setDirty(true)} onChangeCapture={() => setDirty(true)} action={action} aria-busy={pending} className="space-y-4">
    <UnsavedChangesGuard dirty={dirty} busy={pending} />
    {state.status === "error" && <div ref={feedback} tabIndex={-1} role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{state.message}</div>}
    {state.status === "error" && <SessionRecoveryNotice message={state.message} />}
    <fieldset disabled={pending} className="space-y-4 disabled:opacity-70"><legend className="sr-only">Skapa en integrationsnyckel</legend>
      <div><label htmlFor="key-name" className="label">Namn</label><input id="key-name" name="name" required maxLength={200} value={name} onChange={event => setName(event.target.value)} className="input" placeholder="Till exempel bokföringsintegration" /></div>
      <fieldset className="space-y-3"><legend className="font-semibold">Tillåtna IP-adresser (valfritt)</legend>
        <input type="hidden" name="allowedIps" value={allowedIps.map(ip => ip.value.trim()).filter(Boolean).join(",")} />
        <p id="allowed-ips-help" className="text-sm text-stone-600">Lägg till en adress per rad. Lämna alla rader tomma för att tillåta anrop från alla IP-adresser.</p>
        {allowedIps.map((ip, index) => <div key={ip.id} className="flex flex-wrap items-start gap-2"><div className="min-w-0 flex-1"><label htmlFor={`allowed-ip-${ip.id}`} className="label">IP-adress {index + 1}</label><input id={`allowed-ip-${ip.id}`} className="input" placeholder="203.0.113.10 eller 2001:db8::1" maxLength={45} autoComplete="off" spellCheck={false} value={ip.value} onChange={event => setAllowedIps(current => current.map(item => item.id === ip.id ? { ...item, value: event.target.value } : item))} aria-invalid={ipErrors[index] ? true : undefined} aria-describedby={`allowed-ips-help${ipErrors[index] ? ` allowed-ip-error-${ip.id}` : ""}`} />{ipErrors[index] && <p id={`allowed-ip-error-${ip.id}`} className="mt-1 text-sm text-red-800">{ipErrors[index]}</p>}</div>{allowedIps.length > 1 && <button type="button" className="btn-secondary mt-6" aria-label={`Ta bort IP-adress ${index + 1}`} onClick={() => setAllowedIps(current => current.filter(item => item.id !== ip.id))}>Ta bort</button>}</div>)}
        <button type="button" className="btn-secondary" disabled={allowedIps.length >= 32} onClick={() => setAllowedIps(current => [...current, { id: nextIpId.current++, value: "" }])}>Lägg till IP-adress</button>
      </fieldset>
      <fieldset className="space-y-3"><legend className="font-semibold">Behörigheter för integrationen</legend>
        <p className="text-sm text-stone-600">Välj de funktioner integrationen behöver. {selected.length} behörigheter valda.</p>
        <input type="hidden" name="scopes" value={selected.join(",")} />
        <div className="grid gap-3 sm:grid-cols-2">{API_SCOPE_GROUPS.map(group => <fieldset key={group.resource} className="min-w-0 rounded-lg border border-stone-200 p-3"><legend className="px-1 font-medium">{group.label}</legend>{group.scopes.map(scope => <label key={scope} className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={selected.includes(scope)} onChange={() => setSelected(current => current.includes(scope) ? current.filter(value => value !== scope) : [...current, scope])} className="h-5 w-5" /><span>{apiScopeLabel(scope)}</span></label>)}</fieldset>)}</div>
      </fieldset>
      <button type="submit" disabled={!selected.length || ipErrors.some(Boolean)} className="btn-primary">{pending ? "Skapar nyckel …" : "Skapa nyckel"}</button>
      {!selected.length && <p className="text-sm text-stone-600">Välj minst en behörighet för att skapa nyckeln.</p>}
    </fieldset>
  </form>;
}
