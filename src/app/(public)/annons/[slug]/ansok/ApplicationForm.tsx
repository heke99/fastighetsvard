"use client";

import { useActionState, useEffect, useRef, useState, type ChangeEvent } from "react";
import { preserveControlledForm } from "@/lib/preserve-controlled-form";
import { SessionRecoveryNotice } from "@/components/SessionRecoveryNotice";
import { UnsavedChangesGuard } from "@/components/ui/UnsavedChangesGuard";
import { MAX_APPLICATION_MONTHLY_INCOME } from "@/lib/application-income";
import { applicationPrivacyLinkLabel, applicationPrivacyPrefix } from "@/lib/application-privacy";
import { formatStockholmDateTimeInput } from "@/lib/stockholm-time";
import { submitApplicationAction, submitCommercialApplicationAction, type ApplicationFormState } from "./actions";

const initialState: ApplicationFormState = { status: "idle" };

export function ApplicationForm({
  listingId,
  slug,
  hasActiveContract,
  idempotencyKey,
  initialAnswers = {},
  priorSubmittedAt,
  listingCategory = "RENTAL",
}: {
  listingId: string;
  slug: string;
  hasActiveContract: boolean;
  idempotencyKey: string;
  initialAnswers?: Record<string,string>;
  priorSubmittedAt?: string;
  listingCategory?: string;
}) {
  const commercial = listingCategory === "COMMERCIAL";
  const [dirty, setDirty] = useState(false);
  const feedback = useRef<HTMLDivElement>(null);
  const [state, formAction, pending] = useActionState(async (previous: ApplicationFormState, form: FormData): Promise<ApplicationFormState> => {
    try { return await (commercial ? submitCommercialApplicationAction : submitApplicationAction)(previous, form); }
    catch (error) {
      if (error && typeof error === "object" && "digest" in error && String(error.digest).startsWith("NEXT_REDIRECT")) { setDirty(false); throw error; }
      return { status: "error", message: "Svaret kunde inte bekräftas. Dina svar finns kvar. Försök igen med samma ansökan; en redan sparad ansökan skapas inte igen." };
    }
  }, initialState);
  useEffect(() => { if (state.status === "error") feedback.current?.focus(); }, [state]);

  // React resets uncontrolled fields after a server action, including when
  // the action returns a validation error. Keep answers in this form instance.
  const [answers, setAnswers] = useState<Record<string, string>>(commercial ? {} : initialAnswers);
  const [internalTransfer, setInternalTransfer] = useState(false);
  const [consent, setConsent] = useState(false);

  function answerField(name: string) {
    return {
      name,
      "aria-invalid": state.fieldErrors?.[name] ? true as const : undefined,
      value: answers[name] ?? "",
      onChange(event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) {
        const value = event.currentTarget.value;
        setAnswers((current) => ({ ...current, [name]: value }));
      },
    };
  }

  return (
    <><UnsavedChangesGuard dirty={dirty} busy={pending}/>
    <form ref={preserveControlledForm} action={formAction} onChange={() => setDirty(true)} aria-busy={pending} className="card mt-6 space-y-6 p-6" noValidate>
      <input type="hidden" name="listingId" value={listingId} />
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />

      {!commercial && priorSubmittedAt && Object.values(initialAnswers).some(value => value.trim()) && <p className="rounded-lg bg-brand-50 p-3 text-sm text-brand-900">Vi har fyllt i uppgifter från din senaste egna ansökan ({formatStockholmDateTimeInput(priorSubmittedAt)?.slice(0, 10)}). Kontrollera uppgifterna och ändra det som behövs innan du skickar ansökan.</p>}
      {state.status === "error" && (
        <div ref={feedback} tabIndex={-1} role="alert" className="rounded-lg bg-red-50 p-4 text-sm font-medium text-red-800">
          {state.message}
          {state.fieldErrors && <ul className="mt-2 list-disc space-y-1 pl-5">{Object.entries(state.fieldErrors).map(([field,message]) => <li key={field}>{message}</li>)}</ul>}
        </div>
      )}

      <SessionRecoveryNotice message={state.message}/>
      <fieldset disabled={pending} className="space-y-4">
        <legend className="text-lg font-semibold text-stone-900">Önskemål</legend>
        {!commercial && <p className="text-sm text-stone-700">När du har skickat ansökan kan du bjuda in en medsökande under Mina ansökningar.</p>}
        <div>
          <label htmlFor="desiredMoveInDate" className="label">{commercial ? "Önskat tillträdesdatum" : "Önskat inflyttningsdatum"}</label>
          <input id="desiredMoveInDate" {...answerField("desiredMoveInDate")} type="date" aria-describedby={state.fieldErrors?.desiredMoveInDate ? "desiredMoveInDate-error" : undefined} className="input max-w-xs" />
          {state.fieldErrors?.desiredMoveInDate && (
            <p id="desiredMoveInDate-error" className="form-error">{state.fieldErrors.desiredMoveInDate}</p>
          )}
        </div>
        {!commercial && hasActiveContract && (
          <label className="flex min-h-11 items-start gap-2 text-sm text-stone-700">
            <input type="checkbox" name="isInternalTransfer" value="1" checked={internalTransfer} onChange={(event) => setInternalTransfer(event.currentTarget.checked)} className="mt-0.5 h-5 w-5 shrink-0 rounded border-stone-500 text-brand-700" />
            <span>
              Detta är en intern omflyttning – jag vill att mitt nuvarande avtal
              sägs upp i samband med att jag flyttar in i den nya bostaden.
            </span>
          </label>
        )}
      </fieldset>

      {commercial ? <fieldset disabled={pending} className="space-y-4">
        <legend className="text-lg font-semibold text-stone-900">Verksamhet och lokalbehov</legend>
        <p className="text-sm text-stone-700">Du ansöker som kontaktperson för verksamheten. En ansökan är inte ett hyresavtal. Om ett företag ska stå på avtalet behöver avtalsparten bekräftas separat med uthyraren.</p>
        <div><label htmlFor="businessName" className="label">Företagets eller verksamhetens namn *</label><input id="businessName" {...answerField("businessName")} className="input" maxLength={150} required autoComplete="organization"/></div>
        <div><label htmlFor="businessNumber" className="label">Organisationsnummer (om sådant finns)</label><input id="businessNumber" {...answerField("businessNumber")} className="input" maxLength={40}/></div>
        <div><label htmlFor="intendedUse" className="label">Hur ska lokalen användas? *</label><textarea id="intendedUse" {...answerField("intendedUse")} className="input" minLength={10} maxLength={2000} required rows={5}/></div>
        <div><label htmlFor="message" className="label">Övriga uppgifter och önskemål</label><textarea id="message" {...answerField("message")} className="input" maxLength={1500} rows={4}/></div>
      </fieldset> : <>
      <fieldset disabled={pending} className="space-y-4">
        <legend className="text-lg font-semibold text-stone-900">Nuvarande boende</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="currentHousing" className="label">Boendeform</label>
            <select id="currentHousing" {...answerField("currentHousing")} className="input">
              <option value="">Välj …</option>
              <option value="hyresratt">Hyresrätt</option>
              <option value="bostadsratt">Bostadsrätt</option>
              <option value="villa">Villa/radhus</option>
              <option value="inneboende">Inneboende</option>
              <option value="hos_foraldrar">Hos föräldrar</option>
              <option value="annat">Annat</option>
            </select>
          </div>
          {answers.currentHousing === "hyresratt" && <div>
            <label htmlFor="currentLandlord" className="label">Nuvarande hyresvärd</label>
            <input id="currentLandlord" {...answerField("currentLandlord")} className="input" autoComplete="organization" />
          </div>}
        </div>
      </fieldset>

      <fieldset disabled={pending} className="space-y-4">
        <legend className="text-lg font-semibold text-stone-900">Sysselsättning och inkomst</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="employment" className="label">Sysselsättning <span aria-hidden="true" className="text-red-600">*</span></label>
            <select id="employment" {...answerField("employment")} required className="input" aria-describedby={state.fieldErrors?.employment ? "employment-error" : undefined}>
              <option value="">Välj …</option>
              <option value="anstalld">Anställd</option>
              <option value="egen_foretagare">Egen företagare</option>
              <option value="student">Student</option>
              <option value="pensionar">Pensionär</option>
              <option value="arbetssokande">Arbetssökande</option>
              <option value="annat">Annat</option>
            </select>
            {state.fieldErrors?.employment && (
              <p id="employment-error" className="form-error">{state.fieldErrors.employment}</p>
            )}
          </div>
          {answers.employment === "anstalld" && <><div>
            <label htmlFor="employer" className="label">Arbetsgivare</label>
            <input id="employer" {...answerField("employer")} className="input" autoComplete="organization" />
          </div>
          <div>
            <label htmlFor="employmentType" className="label">Anställningsform</label>
            <select id="employmentType" {...answerField("employmentType")} className="input">
              <option value="">Välj …</option>
              <option value="tillsvidare">Tillsvidare</option>
              <option value="visstid">Visstid</option>
              <option value="provanstallning">Provanställning</option>
              <option value="timanstallning">Timanställning</option>
            </select>
          </div></>}
          <div>
            <label htmlFor="monthlyIncome" className="label">Månadsinkomst före skatt (kr) <span aria-hidden="true" className="text-red-600">*</span></label>
            <input id="monthlyIncome" {...answerField("monthlyIncome")} type="number" min="0" max={MAX_APPLICATION_MONTHLY_INCOME} step="0.01" required className="input" aria-describedby={state.fieldErrors?.monthlyIncome ? "income-error" : undefined} />
            {state.fieldErrors?.monthlyIncome && (
              <p id="income-error" className="form-error">{state.fieldErrors.monthlyIncome}</p>
            )}
          </div>
        </div>
        <div>
          <label htmlFor="otherIncome" className="label">Övriga inkomster (bidrag, pension, studiemedel m.m.)</label>
          <input id="otherIncome" {...answerField("otherIncome")} className="input" />
        </div>
      </fieldset>

      <fieldset disabled={pending} className="space-y-4">
        <legend className="text-lg font-semibold text-stone-900">Hushåll och övrigt</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          {listingCategory === "RENTAL" && <div>
            <label htmlFor="pets" className="label">Husdjur</label>
            <input id="pets" {...answerField("pets")} className="input" placeholder="T.ex. 1 katt" />
          </div>}
          <div>
            <label htmlFor="vehicles" className="label">Fordon</label>
            <input id="vehicles" {...answerField("vehicles")} className="input" placeholder="T.ex. 1 personbil" />
          </div>
        </div>
        <div>
          <label htmlFor="references" className="label">Referenser</label>
          <input id="references" {...answerField("references")} className="input" placeholder="Namn och telefonnummer" />
        </div>
        <div>
          <label htmlFor="specialNeeds" className="label">Särskilda behov</label>
          <input id="specialNeeds" {...answerField("specialNeeds")} className="input" />
        </div>
        <div>
          <label htmlFor="message" className="label">Meddelande till uthyraren</label>
          <textarea id="message" {...answerField("message")} rows={4} className="input" />
        </div>
      </fieldset>

      </>}
      <fieldset disabled={pending}>
        <legend className="sr-only">Integritetsinformation</legend>
        <label className="flex min-h-11 items-start gap-2 text-sm text-stone-700">
          <input type="checkbox" name="consent" value="1" checked={consent} onChange={(event) => setConsent(event.currentTarget.checked)} required className="mt-0.5 h-5 w-5 shrink-0 rounded border-stone-500 text-brand-700" aria-invalid={Boolean(state.fieldErrors?.consent)} aria-describedby={state.fieldErrors?.consent ? "consent-error" : undefined} />
          <span>
            {applicationPrivacyPrefix}<a href="/integritetspolicy" className="text-brand-700 underline" target="_blank" rel="noreferrer">{applicationPrivacyLinkLabel}</a>. <span className="block text-xs text-stone-600">Detta bekräftar att du läst informationen, inte att du lämnar ett samtycke.</span>
            <span aria-hidden="true" className="text-red-600"> *</span>
          </span>
        </label>
        {state.fieldErrors?.consent && (
          <p id="consent-error" className="form-error">{state.fieldErrors.consent}</p>
        )}
      </fieldset>


      <button type="submit" disabled={pending} className="btn-primary w-full sm:w-auto">
        {pending ? "Skickar ansökan …" : "Skicka ansökan"}
      </button>
    </form></>
  );
}
