"use client";

import { useState } from "react";
import { ACTIONS, RESOURCES, type Resource } from "@/lib/permissions";
import { ACTION_LABELS, RESOURCE_LABELS, permissionLabel } from "@/lib/settings-navigation";

export function RolePermissionPicker({ canGrantAll }: { canGrantAll: boolean }) {
  const [resource, setResource] = useState<Resource>("properties");
  const [selected, setSelected] = useState<string[]>([]);
  const toggle = (permission: string) => setSelected(values => values.includes(permission) ? values.filter(value => value !== permission) : [...values, permission]);
  return <fieldset className="space-y-3 rounded-lg border border-stone-200 p-4"><legend className="px-1 font-semibold">Behörigheter</legend>
    <input type="hidden" name="permissions" value={selected.join(",")} />
    <div><label htmlFor="permission-resource" className="label">Område</label><select id="permission-resource" value={resource} onChange={event => setResource(event.target.value as Resource)} className="input">{RESOURCES.map(value => <option key={value} value={value}>{RESOURCE_LABELS[value]}</option>)}</select></div>
    <div className="grid gap-2 sm:grid-cols-2">{ACTIONS.map(action => <label key={action} className="flex min-h-11 items-center gap-3 rounded-lg border border-stone-200 px-3"><input type="checkbox" checked={selected.includes(`${resource}:${action}`)} onChange={() => toggle(`${resource}:${action}`)} className="h-5 w-5" />{ACTION_LABELS[action]}</label>)}</div>
    <p className="text-sm text-stone-600">Välj ett område och markera åtgärderna. Dina val behålls när du byter område.</p>
    {canGrantAll && <details><summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">Fullständig åtkomst</summary><label className="flex min-h-11 items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm"><input type="checkbox" checked={selected.includes("*")} onChange={() => toggle("*")} className="mt-1 h-5 w-5" />Ge fullständig åtkomst till alla funktioner. Detta inkluderar användare, roller och systeminställningar.</label></details>}
    <div aria-live="polite"><p className="font-medium">{selected.length} valda behörigheter</p>{selected.length > 0 && <ul className="mt-2 space-y-1">{selected.map(permission => <li key={permission} className="flex items-center justify-between gap-2 rounded-md bg-stone-50 pl-3 text-sm"><span>{permissionLabel(permission)}</span><button type="button" className="btn-secondary min-h-11 shrink-0" aria-label={`Ta bort ${permissionLabel(permission)}`} onClick={() => toggle(permission)}>Ta bort</button></li>)}</ul>}</div>
  </fieldset>;
}
