"use client";

import { useActionState, useState, useRef, useLayoutEffect } from "react";
import type { AdminFormState } from "@/app/admin/actions";

const initialState: AdminFormState = { status: "idle" };

/**
 * Generellt formulär för admin-serveractions med statusmeddelande.
 * children renderas som formulärfält.
 */
export function ActionForm({
  action,
  submitLabel,
  submitClassName = "btn-primary",
  children,
  className,
  renderResult,
  initialOperationId,
}: {
  action: (prev: AdminFormState, formData: FormData) => Promise<AdminFormState>;
  submitLabel: string;
  submitClassName?: string;
  children: React.ReactNode;
  className?: string;
  renderResult?: (data: Record<string, unknown>) => React.ReactNode;
  initialOperationId?: string;
}) {
  const formRef=useRef<HTMLFormElement>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const lastValues=useRef<{element:HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement;value:string;checked?:boolean;selected?:boolean[]}[]>([]);
  const [state, formAction, pending] = useActionState(async (prev:AdminFormState,formData:FormData)=>{
    lastValues.current=Array.from(formRef.current?.elements??[]).flatMap<(typeof lastValues.current)[number]>(el=>{
      if ("name" in el && /password|secret|credential|token|api.?key|signature/i.test(String(el.name))) return [];
      if(el instanceof HTMLInputElement && !["hidden","file","password","submit","button","reset"].includes(el.type)) return [{element:el,value:el.value,checked:el.checked}];
      if(el instanceof HTMLTextAreaElement) return [{element:el,value:el.value}];
      if(el instanceof HTMLSelectElement) return [{element:el,value:el.value,selected:Array.from(el.options).map(o=>o.selected)}];
      return [];
    });
    try { return await action(prev, formData); }
    catch { return { status: "error", message: "Åtgärden kunde inte bekräftas. Kontrollera om ändringen sparats innan du försöker igen. Formuläret finns kvar." } as AdminFormState; }
  }, initialState);
  useLayoutEffect(()=>{
    if(state.status==="error") for(const entry of lastValues.current){
      if(!entry.element.isConnected) continue;
      entry.element.value=entry.value;
      if(entry.element instanceof HTMLInputElement && entry.checked!==undefined)entry.element.checked=entry.checked;
      if(entry.element instanceof HTMLSelectElement && entry.selected) Array.from(entry.element.options).forEach((o,i)=>o.selected=!!entry.selected?.[i]);
    }
    if (state.status === "error") feedbackRef.current?.focus();
    lastValues.current=[];
  },[state]);
  const [operationId] = useState(initialOperationId);

  return (
    <form ref={formRef} action={formAction} className={className ?? "space-y-4"} aria-busy={pending}>
      {state.status === "error" && (
        <div ref={feedbackRef} tabIndex={-1} role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-800">
          {state.message}
        </div>
      )}
      {state.status === "success" && (
        <div role="status" className="rounded-lg bg-brand-50 p-3 text-sm font-medium text-brand-800 break-all">
          {state.message}
          {state.data?.key ? (
            <code className="mt-2 block rounded bg-white p-2 font-mono text-xs">{String(state.data.key)}</code>
          ) : null}
        </div>
      )}
      {operationId && <input type="hidden" name="operationId" value={String(state.data?.nextOperationId ?? operationId)} />}
      {children}
      {state.status === "success" && state.data && renderResult
        ? renderResult(state.data)
        : null}
      <button type="submit" disabled={pending} className={`min-h-11 ${submitClassName}`}>
        {pending ? "Arbetar …" : submitLabel}
      </button>
    </form>
  );
}
