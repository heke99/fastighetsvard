"use client";

import { useId, useRef, useState } from "react";
import { appendMessageTemplate, SUPPLEMENT_TEMPLATES } from "@/lib/supplement-templates";

export function SupplementRequestFields() {
  const id = useId();
  const [templateId, setTemplateId] = useState<string>(SUPPLEMENT_TEMPLATES[0].id);
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  return <div className="max-w-2xl space-y-3">
    <div className="flex flex-wrap items-end gap-2"><div className="min-w-0 flex-1"><label htmlFor={`${id}-template`} className="label">Meddelandemall</label><select id={`${id}-template`} value={templateId} onChange={event => setTemplateId(event.target.value)} className="input">{SUPPLEMENT_TEMPLATES.map(template => <option key={template.id} value={template.id}>{template.label}</option>)}</select></div><button type="button" className="btn-secondary" onClick={() => {
      const template = SUPPLEMENT_TEMPLATES.find(item => item.id === templateId)!;
      const next = appendMessageTemplate(body, template.body, 4000);
      if (next === null) { setError("Texten blir längre än 4 000 tecken. Korta meddelandet innan du lägger till mallen."); return; }
      setBody(next); setError(""); input.current?.dispatchEvent(new Event("input", { bubbles: true })); input.current?.focus();
    }}>Lägg till malltext</button></div>
    <p className="text-sm text-stone-600">Malltext läggs efter det du redan skrivit. Anpassa meddelandet till vad som behövs för just den här ansökan.</p>
    <div><label htmlFor={`${id}-body`} className="label">Vilka uppgifter behöver kompletteras?</label><textarea ref={input} id={`${id}-body`} name="supplementRequest" required maxLength={4000} rows={5} value={body} onChange={event => { setBody(event.target.value); setError(""); }} className="input" aria-describedby={`${id}-count${error ? ` ${id}-error` : ""}`} /><p id={`${id}-count`} className="mt-1 text-xs text-stone-600">{body.length} av 4 000 tecken</p>{error && <p id={`${id}-error`} role="alert" className="mt-1 text-sm text-red-800">{error}</p>}</div>
  </div>;
}
