"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";
import { appendMessageTemplate } from "@/lib/supplement-templates";
import { sameStaffMessageDraft, STAFF_MESSAGE_TEMPLATES, type StaffMessageDraft, type StaffMessageFormState } from "@/lib/staff-messages";
import { staffMessageFormAction } from "./actions";
import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";

export function StaffMessageForm({ properties, initialOperationId, canSendOperational }: { canSendOperational: boolean; properties: { id: string; name: string; address: string; city: string; buildings?: { id: string; name: string; address: string | null }[] }[]; initialOperationId: string }) {
  const [draft, setDraft] = useState<StaffMessageDraft>({ propertyId: "", subject: "", body: "", important: false });
  const [templateId, setTemplateId] = useState<string>(STAFF_MESSAGE_TEMPLATES[0].id);
  const [templateError, setTemplateError] = useState("");
  const [operationId] = useState(initialOperationId);
  const [confirmed, setConfirmed] = useState(false);
  const feedback = useRef<HTMLDivElement>(null);
  const [state, action, pending] = useActionState(async (previous: StaffMessageFormState, form: FormData): Promise<StaffMessageFormState> => {
    try { return await staffMessageFormAction(previous, form); }
    catch { return { ...previous, status: "error", message: "Utskicket kunde inte bekräftas. Dina uppgifter finns kvar. Kontrollera utskickshistoriken innan du försöker igen." }; }
  }, { status: "idle" } as StaffMessageFormState);
  const preview = state.preview && sameStaffMessageDraft(draft, state.preview.draft) ? state.preview : undefined;
  const recipientPage = preview?.recipientPage ?? 1;
  const buildings = properties.find(property => property.id === draft.propertyId)?.buildings ?? [];
  useEffect(() => { if (state.status !== "idle") feedback.current?.focus(); setConfirmed(false); }, [state]);
  function change<K extends keyof StaffMessageDraft>(key: K, value: StaffMessageDraft[K]) { setDraft(current => ({ ...current, [key]: value, ...(key === "propertyId" ? { buildingId: "" } : {}) })); setConfirmed(false); }

  if (state.status === "success" && state.receipt) return <div ref={feedback} tabIndex={-1} className="space-y-4"><div role="status" className="rounded-lg bg-brand-50 p-4 text-brand-900"><h2 className="font-semibold">Meddelandet är sparat i mottagarnas inkorgar</h2><p className="mt-2">{state.receipt.recipientCount} hyresgäster fick ett meddelande i Mina sidor. Leverans och läsmarkeringar visas i utskickshistoriken.</p></div><p className="text-sm text-stone-600">Kanalen är Mina sidor. Ingen e-postleverans ingår i den här kvittensen.</p><div className="flex flex-wrap gap-2"><Link href="/admin/meddelanden" className="btn-primary">Till utskickshistoriken</Link><Link href={`/admin/meddelanden?vy=ny&efter=${encodeURIComponent(state.receipt.batchId)}`} className="btn-secondary">Skriv ett nytt meddelande</Link></div></div>;

  return <form action={action} ref={preserveControlledForm} aria-busy={pending} className="space-y-5">
    <UnsavedChangesGuard dirty={Boolean(draft.subject || draft.body || draft.propertyId || draft.important)} busy={pending} />
    <input type="hidden" name="operationId" value={operationId} />
    <input type="hidden" name="snapshot" value={preview?.snapshot ?? ""} />
    {state.status === "error" && <div ref={feedback} tabIndex={-1} role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{state.message}</div>}
    {state.status === "error" && <SessionRecoveryNotice message={state.message} />}
    <fieldset disabled={pending} className="space-y-4 disabled:opacity-70"><legend className="sr-only">Skriv meddelande till fastighetens hyresgäster</legend>
      <div><label htmlFor="message-property" className="label">Fastighet</label><select id="message-property" name="propertyId" className="input" required value={draft.propertyId} onChange={event => change("propertyId", event.target.value)}><option value="">Välj fastighet</option>{properties.map(property => <option key={property.id} value={property.id}>{property.name} · {property.address}, {property.city}</option>)}</select></div>
      {buildings.length > 0 && <div><label htmlFor="message-building" className="label">Byggnad</label><select id="message-building" name="buildingId" value={draft.buildingId ?? ""} onChange={event => change("buildingId", event.target.value)} className="input"><option value="">Hela fastigheten</option>{buildings.map(building => <option key={building.id} value={building.id}>{building.name}{building.address ? ` · ${building.address}` : ""}</option>)}</select></div>}
      <div className="flex flex-wrap items-end gap-2"><div className="min-w-0 flex-1"><label htmlFor="message-template" className="label">Meddelandemall</label><select id="message-template" value={templateId} onChange={event => setTemplateId(event.target.value)} className="input">{STAFF_MESSAGE_TEMPLATES.map(template => <option key={template.id} value={template.id}>{template.label}</option>)}</select></div><button type="button" className="btn-secondary" onClick={() => {
        const template = STAFF_MESSAGE_TEMPLATES.find(item => item.id === templateId)!;
        const body = appendMessageTemplate(draft.body, template.body, 8000);
        if (body === null) { setTemplateError("Meddelandet blir längre än 8 000 tecken. Korta texten innan du lägger till mallen."); return; }
        setDraft(current => ({ ...current, subject: current.subject || template.subject, body })); setTemplateError(""); setConfirmed(false);
      }}>Lägg till mall</button></div>
      <p className="text-sm text-stone-600">Mallen läggs efter din text. Fyll i uppgifterna inom dubbla klamrar och anpassa meddelandet innan du granskar det.</p>
      {templateError && <p role="alert" className="text-sm text-red-800">{templateError}</p>}
      <div><label htmlFor="message-subject" className="label">Rubrik</label><input id="message-subject" name="subject" required maxLength={200} value={draft.subject} onChange={event => change("subject", event.target.value)} className="input" /></div>
      <div><label htmlFor="message-body" className="label">Meddelande</label><textarea id="message-body" name="body" required maxLength={8000} rows={9} value={draft.body} onChange={event => change("body", event.target.value)} className="input" aria-describedby="message-body-count" /><p id="message-body-count" className="mt-1 text-xs text-stone-600">{draft.body.length} av 8 000 tecken</p></div>
      {canSendOperational && <label className="flex min-h-11 items-start gap-3 rounded-lg border border-stone-200 p-3 text-sm"><input type="checkbox" name="important" value="yes" checked={draft.important} onChange={event => change("important", event.target.checked)} className="mt-1 h-5 w-5 shrink-0" /><span><strong>Viktigt driftsmeddelande</strong><span className="mt-1 block text-stone-600">Visas som viktigt i Mina sidor och skickas även till hyresgäster som valt bort valfri information. Använd för information som de berörda behöver få.</span></span></label>}
      <p className="text-sm text-stone-600">Målgruppen är aktuella hyresgäster och medhyresgäster i den valda fastigheten eller byggnaden. Framtida och avslutade hyresförhållanden ingår inte. Valfria meddelanden följer mottagarens aviseringsinställning. Mottagarna kontrolleras igen när du skickar.</p>
      <button type="submit" name="intent" value="preview" formNoValidate className="btn-secondary">{pending ? "Arbetar …" : "Granska meddelande och mottagare"}</button>
      {preview && <section ref={state.status === "preview" ? feedback : undefined} tabIndex={-1} className="space-y-4 rounded-lg border border-brand-200 bg-brand-50 p-4" aria-labelledby="message-preview-heading">
        <h2 id="message-preview-heading" className="font-semibold">Förhandsgranskning: {preview.propertyName}{preview.buildingName ? ` · ${preview.buildingName}` : ""}</h2>
        <p className="text-sm">{preview.recipientCount} mottagare · kanal: inkorg i Mina sidor · {draft.important ? "viktigt driftsmeddelande" : "valfri information"}.</p>
        <p className="text-sm">Av alla valda har {preview.reachableCount} ett aktivt och verifierat konto. {preview.recipientCount - preview.reachableCount} saknar ett sådant konto.</p>
        <p className="text-sm">{preview.emailCount} unika e-postadresser matchar verifierade konton för eventuell avisering. Detta är ingen leveransbekräftelse.</p>
        {preview.excludedByPreference > 0 && <p className="text-sm">{preview.excludedByPreference} aktuella hyresgäster har valt bort valfri information och ingår inte.</p>}
        <div className="space-y-2 rounded-lg bg-white p-3"><h3 className="font-semibold [overflow-wrap:anywhere]">{draft.subject}</h3><p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{draft.body}</p></div>
        <div><h3 className="font-semibold">Mottagare</h3><p className="mt-1 text-sm">Meddelandet sparas även för mottagare vars konto ännu inte är aktiverat. De kan läsa det efter aktivering.</p><ul className="mt-2 divide-y divide-brand-200 text-sm">{preview.recipients.map((recipient, index) => <li key={`${recipientPage}-${index}`} className="flex flex-wrap justify-between gap-2 py-2"><span>{recipient.name}</span><span className="text-stone-600">{recipient.activeAccount ? "Aktivt konto" : "Konto behöver aktiveras"}</span></li>)}</ul>{preview.recipientCount > 50 && <nav className="mt-2 flex flex-wrap items-center gap-2" aria-label="Mottagarsidor"><button type="submit" name="recipientPage" value={recipientPage - 1} formNoValidate className="btn-secondary" disabled={recipientPage === 1}>Föregående</button><span className="text-sm">Sida {recipientPage} av {Math.ceil(preview.recipientCount / 50)}</span><button type="submit" name="recipientPage" value={recipientPage + 1} formNoValidate className="btn-secondary" disabled={recipientPage * 50 >= preview.recipientCount}>Nästa</button></nav>}</div>
        {preview.recipientCount > 0 ? <><label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" name="confirm" value="yes" required checked={confirmed} onChange={event => setConfirmed(event.target.checked)} className="mt-1 h-5 w-5 shrink-0" /><span>Jag har granskat meddelandet och bekräftar att det ska sparas i dessa {preview.recipientCount} mottagares inkorgar.</span></label><button type="submit" name="intent" value="send" disabled={!confirmed} className="btn-primary">{pending ? "Skickar …" : `Spara i ${preview.recipientCount} ${preview.recipientCount === 1 ? "inkorg" : "inkorgar"}`}</button></> : <p role="status" className="text-sm">Det finns inga mottagare för urvalet. Inget meddelande kan skickas.</p>}
      </section>}
    </fieldset>
  </form>;
}
