"use client";

import Link from "next/link";
import { useActionState, useState, useRef, useLayoutEffect, useCallback } from "react";
import type { AdminFormState } from "@/app/admin/actions";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";
import { attachFieldFeedback } from "@/lib/form-field-feedback";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";
import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";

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
  submitDisabled = false,
}: {
  action: (prev: AdminFormState, formData: FormData) => Promise<AdminFormState>;
  submitLabel: string;
  submitClassName?: string;
  children: React.ReactNode;
  className?: string;
  renderResult?: (data: Record<string, unknown>) => React.ReactNode;
  initialOperationId?: string;
  submitDisabled?: boolean;
}) {
  const feedbackRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // React resets action forms during its commit. An inline callback ref would
  // detach this native listener during that same commit, before the new ref is
  // attached. Keep its identity stable across pending and error renders.
  const attachForm = useCallback((form: HTMLFormElement | null) => {
    formRef.current = form;
    return preserveControlledForm(form);
  }, []);
  const [operationId, setOperationId] = useState(initialOperationId);
  const [dirty, setDirty] = useState(false);
  const [successfulSubmissions, setSuccessfulSubmissions] = useState(0);
  const [state, formAction, pending] = useActionState(async (prev:AdminFormState,formData:FormData)=>{
    try {
      const result = await action(prev, formData);
      // Native form.reset can clear files and controlled checkboxes even after
      // a rejected server result. Reset the fields, including child state,
      // only after the server has explicitly confirmed success.
      if (result.status === "success") {
        if (operationId && typeof result.data?.nextOperationId === "string" && result.data.nextOperationId) {
          setOperationId(result.data.nextOperationId);
        }
        setSuccessfulSubmissions(value => value + 1);
        setDirty(false);
      }
      return result;
    }
    catch { return { status: "error", message: "Åtgärden kunde inte bekräftas. Kontrollera om ändringen sparats innan du försöker igen. Formuläret finns kvar." } as AdminFormState; }
  }, initialState);
  useLayoutEffect(()=>{
    const cleanup = formRef.current ? attachFieldFeedback(formRef.current, state.fieldErrors) : undefined;
    if (state.status === "error") feedbackRef.current?.focus();
    return cleanup;
  },[state]);


  return (
    <form ref={attachForm} action={formAction} className={className ?? "space-y-4"} aria-busy={pending} onInputCapture={() => setDirty(true)} onChangeCapture={() => setDirty(true)}>
      <UnsavedChangesGuard dirty={dirty} busy={pending} />
      {state.status === "error" && (
        <div ref={feedbackRef} tabIndex={-1} role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-800">
          {state.message}
          <SessionRecoveryNotice message={state.message} />
        </div>
      )}
      {state.status === "success" && (
        <div role="status" className="rounded-lg bg-brand-50 p-3 text-sm font-medium text-brand-800 break-all">
          {state.message}
          {typeof state.data?.registeredTenantId === "string" && (
            <Link href={`/admin/hyresgaster/${encodeURIComponent(state.data.registeredTenantId)}#konto`} className="mt-2 block underline">
              Öppna personkort och kontrollera inbjudan
            </Link>
          )}
          {state.data?.key ? (
            <code className="mt-2 block rounded bg-white p-2 font-mono text-xs">{String(state.data.key)}</code>
          ) : null}
        </div>
      )}
      {operationId && <input type="hidden" name="operationId" value={operationId} />}
      <fieldset key={successfulSubmissions} disabled={pending} className="contents">
        {children}
      </fieldset>
      {state.status === "success" && state.data && renderResult
        ? renderResult(state.data)
        : null}
      <button type="submit" disabled={pending || submitDisabled} className={`min-h-11 min-w-11 max-w-full whitespace-normal [overflow-wrap:anywhere] ${submitClassName}`}>
        {pending ? "Arbetar …" : submitLabel}
      </button>
    </form>
  );
}
