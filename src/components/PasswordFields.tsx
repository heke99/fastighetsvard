"use client";

import { useState } from "react";

export function PasswordInput({ id, name = "password", label = "Lösenord", autoComplete = "current-password", value, onChange, error, describedBy, minLength, disabled }: {
  id: string; name?: string; label?: string; autoComplete?: string; value?: string;
  onChange?: (value: string) => void; error?: string; describedBy?: string; minLength?: number; disabled?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  return <div>
    <label htmlFor={id} className="label">{label}</label>
    <div className="flex items-stretch gap-2">
      <input id={id} name={name} type={visible ? "text" : "password"} autoComplete={autoComplete}
        value={value} onChange={onChange ? event => onChange(event.target.value) : undefined}
        required minLength={minLength} disabled={disabled} className="input min-w-0"
        aria-invalid={error ? true : undefined} aria-describedby={[describedBy, error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined} />
      <button type="button" disabled={disabled} className="btn-secondary shrink-0 px-3" aria-controls={id}
        aria-label={`${visible ? "Dölj" : "Visa"} ${label.toLowerCase()}`} aria-pressed={visible} onClick={() => setVisible(current => !current)}>{visible ? "Dölj" : "Visa"}</button>
    </div>
    {error && <p id={`${id}-error`} className="form-error">{error}</p>}
  </div>;
}

export function PasswordFields({ errors, disabled = false, prefix = "", label = "Lösenord" }: {
  errors?: Record<string, string>; disabled?: boolean; prefix?: string; label?: string;
}) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const mismatch = confirmation.length > 0 && password !== confirmation;
  return <div className="space-y-4">
    <PasswordInput id={`${prefix}password`} label={`${label} (minst 10 tecken)`} value={password} onChange={setPassword}
      autoComplete="new-password" minLength={10} disabled={disabled} error={errors?.password} describedBy={`${prefix}password-requirements`} />
    <p id={`${prefix}password-requirements`} role="status" className={`text-sm ${password.length >= 10 ? "text-brand-800" : "text-stone-600"}`}>
      {password.length >= 10 ? "✓ Kravet på minst 10 tecken är uppfyllt." : `Minst 10 tecken krävs${password ? ` – ${10 - password.length} tecken återstår` : ""}.`}
    </p>
    <PasswordInput id={`${prefix}passwordConfirm`} name="passwordConfirm" label="Upprepa lösenord" value={confirmation} onChange={setConfirmation}
      autoComplete="new-password" disabled={disabled} error={errors?.passwordConfirm} describedBy={confirmation ? `${prefix}password-match` : undefined} />
    {confirmation && <p id={`${prefix}password-match`} role="status" className={`text-sm ${mismatch ? "text-red-800" : "text-brand-800"}`}>
      {mismatch ? "Lösenorden stämmer inte överens ännu." : "✓ Lösenorden stämmer överens."}
    </p>}
  </div>;
}
