"use client";

import { useState } from "react";
import { permissionLabel } from "@/lib/settings-navigation";

export type RoleOption = { id: string; name: string; description: string; permissions: string[] };
export function RoleSelect({ id, roles, defaultValue = "" }: { id: string; roles: RoleOption[]; defaultValue?: string }) {
  const [value, setValue] = useState(defaultValue);
  const selected = roles.find(role => role.id === value);
  return <div><label htmlFor={id} className="label">Personalroll</label><select id={id} name="roleId" value={value} onChange={event => setValue(event.target.value)} required className="input" aria-describedby={`${id}-description`}><option value="" disabled>Välj roll</option>{roles.map(role => <option key={role.id} value={role.id}>{role.name}</option>)}</select><div id={`${id}-description`} className="mt-2 rounded-lg bg-stone-50 p-3 text-sm text-stone-700">{selected ? <><p>{selected.description || "Ingen ansvarsbeskrivning angiven."}</p><details className="mt-2"><summary className="min-h-11 cursor-pointer py-3 font-medium text-brand-800">Visa rollens behörigheter ({selected.permissions.length})</summary><ul className="space-y-1">{selected.permissions.map(permission => <li key={permission}>{permissionLabel(permission)}</li>)}</ul></details></> : "Välj en roll för att se vilket ansvar och vilken åtkomst kontot får."}</div></div>;
}
