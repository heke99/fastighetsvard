"use client";

import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import { registerAction, type AuthFormState } from "@/app/(public)/auth-actions";

import { PasswordFields } from "@/components/PasswordFields";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";
import { withAuthFeedback } from "@/lib/auth-form-feedback";

const initialState: AuthFormState = { status: "idle" };

export function RegisterForm({ next }: { next?: string }) {
  const [state, formAction, pending] = useActionState(withAuthFeedback(registerAction), initialState);
  const formRef = useRef<HTMLFormElement>(null);
  const attachForm = useCallback((form: HTMLFormElement | null) => { formRef.current = form; return preserveControlledForm(form); }, []);
  const [fields,setFields] = useState({firstName:"",lastName:"",email:"",phone:""});
  const [consent,setConsent] = useState(false);
  useEffect(() => {
    if (state.status === "error") {
      (formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? formRef.current?.querySelector<HTMLElement>('[role="alert"]'))?.focus();
    }
  }, [state]);


  return (
    <form ref={attachForm} aria-busy={pending} action={formAction} className="card mt-6 space-y-4 p-6" noValidate>
      {next && <input type="hidden" name="next" value={next} />}
      {state.status === "error" && (
        <div role="alert" tabIndex={-1} className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-800">
          {state.message}
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="firstName" className="label">Förnamn</label>
          <input id="firstName" name="firstName" value={fields.firstName} onChange={e=>setFields(previous=>({...previous,firstName:e.target.value}))} aria-invalid={Boolean(state.fieldErrors?.firstName)} aria-describedby={state.fieldErrors?.firstName ? "firstName-error" : undefined} autoComplete="given-name" required className="input" />
          {state.fieldErrors?.firstName && <p id="firstName-error" className="form-error">{state.fieldErrors.firstName}</p>}
        </div>
        <div>
          <label htmlFor="lastName" className="label">Efternamn</label>
          <input id="lastName" name="lastName" value={fields.lastName} onChange={e=>setFields(previous=>({...previous,lastName:e.target.value}))} aria-invalid={Boolean(state.fieldErrors?.lastName)} aria-describedby={state.fieldErrors?.lastName ? "lastName-error" : undefined} autoComplete="family-name" required className="input" />
          {state.fieldErrors?.lastName && <p id="lastName-error" className="form-error">{state.fieldErrors.lastName}</p>}
        </div>
      </div>
      <div>
        <label htmlFor="email" className="label">E-postadress</label>
        <input id="email" name="email" value={fields.email} onChange={e=>setFields(previous=>({...previous,email:e.target.value}))} aria-invalid={Boolean(state.fieldErrors?.email)} aria-describedby={state.fieldErrors?.email ? "email-error" : undefined} type="email" autoComplete="email" required className="input" />
        {state.fieldErrors?.email && <p id="email-error" className="form-error">{state.fieldErrors.email}</p>}
      </div>
      <div>
        <label htmlFor="phone" className="label">Telefonnummer (valfritt)</label>
        <input id="phone" name="phone" value={fields.phone} onChange={e=>setFields(previous=>({...previous,phone:e.target.value}))} type="tel" autoComplete="tel" maxLength={30} aria-invalid={Boolean(state.fieldErrors?.phone)} aria-describedby={state.fieldErrors?.phone?"phone-error":undefined} className="input" />
        {state.fieldErrors?.phone && <p id="phone-error" className="form-error">{state.fieldErrors.phone}</p>}
      </div>
      <PasswordFields errors={state.fieldErrors} disabled={pending} />
      <label className="flex items-start gap-2 text-sm text-stone-700">
        <input type="checkbox" name="consent" checked={consent} onChange={e=>setConsent(e.target.checked)} aria-invalid={Boolean(state.fieldErrors?.consent)} aria-describedby={state.fieldErrors?.consent ? "consent-error" : undefined} value="1" required className="mt-0.5 h-5 w-5 shrink-0 rounded border-stone-500 text-brand-700" />
        <span>
          Jag godkänner att Östgöta El Teknik AB, som driver FaddeBo, behandlar mina personuppgifter enligt{" "}
          <a href="/integritetspolicy" className="text-brand-700 underline">integritetspolicyn</a>.
        </span>
      </label>
      {state.fieldErrors?.consent && <p id="consent-error" className="form-error">{state.fieldErrors.consent}</p>}
      <button type="submit" disabled={pending} className="btn-primary w-full">
        {pending ? "Skapar konto …" : "Skapa konto"}
      </button>
    </form>
  );
}
