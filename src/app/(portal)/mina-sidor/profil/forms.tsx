"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";
import { updateProfileAction, type ProfileFormState } from "./actions";

const initialState: ProfileFormState = { status: "idle" };

export function ProfileForm({
  initial,
}: {
  initial: {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    address: string;
    postalCode: string;
    city: string;
  };
}) {
  const [baseline, setBaseline] = useState(initial);
  const [refreshed, setRefreshed] = useState(false);
  const [values, setValues] = useState(initial);
  const dirty = Object.keys(values).some(key => values[key as keyof typeof values] !== baseline[key as keyof typeof baseline]);
  const errorSummary = useRef<HTMLDivElement>(null);
  const [state, formAction, pending] = useActionState(async (previous: ProfileFormState, form: FormData): Promise<ProfileFormState> => {
    try {
      setRefreshed(false);
      const result = await updateProfileAction(previous, form);
      if (result.status === "success") {
        const saved = { ...values, ...result.profile };
        setValues(saved);
        setBaseline(saved);
      }
      return result;
    }
    catch { return { status: "error", message: "Sparningen kunde inte bekräftas. Dina uppgifter finns kvar i formuläret. Försök igen." }; }
  }, initialState);
  useEffect(() => { if (state.status === "error") errorSummary.current?.focus(); }, [state]);
  function field(name: keyof NonNullable<ProfileFormState["fieldErrors"]>) {
    return {
      value: values[name],
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => setValues(current => ({ ...current, [name]: event.target.value })),
      "aria-invalid": state.fieldErrors?.[name] ? true as const : undefined,
      "aria-describedby": state.fieldErrors?.[name] ? `${name}-error` : undefined,
    };
  }
  function fieldError(name: keyof NonNullable<ProfileFormState["fieldErrors"]>) {
    return state.fieldErrors?.[name] ? <p id={`${name}-error`} className="mt-1 text-sm text-red-800">{state.fieldErrors[name]}</p> : null;
  }

  return (
    <><UnsavedChangesGuard dirty={dirty} busy={pending}/>
    <form ref={preserveControlledForm} action={formAction} className="card space-y-4 p-6" noValidate aria-busy={pending}>
      <input type="hidden" name="original" value={JSON.stringify({ ...baseline, email: undefined })} />
      {dirty && <p role="status" className="text-sm">Osparade ändringar</p>}
      {state.status === "error" && !refreshed && (
        <div ref={errorSummary} tabIndex={-1} role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-800">
          {state.message}
          {state.conflict && state.profile && <button type="button" className="btn-secondary mt-2" onClick={() => {
            const latest = { ...baseline, ...state.profile };
            setBaseline(latest);
            setValues(latest);
            setRefreshed(true);
          }}>Läs in sparade uppgifter och släng mina ändringar</button>}
        </div>
      )}
      <SessionRecoveryNotice message={state.message}/>
      {state.status === "success" && !dirty && (
        <div role="status" className="rounded-lg bg-brand-50 p-3 text-sm font-medium text-brand-800">
          Dina uppgifter är sparade.
        </div>
      )}
      <fieldset disabled={pending} className="space-y-4">
      <legend className="sr-only">Dina kontaktuppgifter</legend>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="firstName" className="label">Förnamn</label>
          <input id="firstName" name="firstName" {...field("firstName")} autoComplete="given-name" maxLength={100} required className="input" />
          {fieldError("firstName")}
        </div>
        <div>
          <label htmlFor="lastName" className="label">Efternamn</label>
          <input id="lastName" name="lastName" {...field("lastName")} autoComplete="family-name" maxLength={100} required className="input" />
          {fieldError("lastName")}
        </div>
      </div>
      <div>
        <label htmlFor="email" className="label">E-postadress</label>
        <input id="email" name="email" type="email" value={initial.email} readOnly autoComplete="email" aria-describedby="profile-email-help" className="input bg-stone-50 text-stone-600" />
        <p id="profile-email-help" className="mt-1 text-xs text-stone-600">
          Byt adress i avsnittet ”Byt e-postadress”. Den nya adressen måste verifieras.
        </p>
      </div>
      <div>
        <label htmlFor="phone" className="label">Telefonnummer</label>
        <input id="phone" name="phone" type="tel" {...field("phone")} autoComplete="tel" maxLength={30} className="input" />
        {fieldError("phone")}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="sm:col-span-2">
          <label htmlFor="address" className="label">Adress</label>
          <input id="address" name="address" {...field("address")} autoComplete="street-address" maxLength={200} className="input" />
          {fieldError("address")}
        </div>
        <div>
          <label htmlFor="postalCode" className="label">Postnummer</label>
          <input id="postalCode" name="postalCode" {...field("postalCode")} autoComplete="postal-code" maxLength={10} className="input" />
          {fieldError("postalCode")}
        </div>
      </div>
      <div className="max-w-xs">
        <label htmlFor="city" className="label">Ort</label>
        <input id="city" name="city" {...field("city")} autoComplete="address-level2" maxLength={100} className="input" />
        {fieldError("city")}
      </div>
      <button type="submit" disabled={pending} className="btn-primary">
        {pending ? "Sparar …" : "Spara uppgifter"}
      </button>
      </fieldset>
    </form></>
  );
}

export function DataExportButton() {
  return (
    <a href="/api/auth/gdpr-export?format=html" className="btn-secondary" download>
      Ladda ner läsbart registerutdrag
    </a>
  );
}
