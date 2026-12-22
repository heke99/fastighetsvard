"use client";

import { useState } from "react";
import type { InternalTransferCase } from "@/lib/repositories/internal-transfers";

type Option = InternalTransferCase["oldContractOptions"][number];

export function transferBounds(option: Option, start: string) {
  const previous = new Date(start.slice(0, 10));
  previous.setUTCDate(previous.getUTCDate() - 1);
  const minimum = [option.earliestEndDate, previous.toISOString().slice(0, 10)].sort()[1];
  return { minimum, maximum: option.endDate ?? undefined, impossible: Boolean(option.endDate && option.endDate < minimum) };
}

export function TransferDateFields({ id, options, start, oldId, saved }: {
  id: string; options: Option[]; start: string; oldId: string | null; saved: string | null;
}) {
  const [selected, setSelected] = useState(oldId ?? "");
  const option = options.find(row => row.id === selected);
  const bounds = option && transferBounds(option, start);
  const suggested = selected === oldId && saved ? saved.slice(0, 10) : bounds?.minimum;
  return <>
    <div><label htmlFor={`transfer-old-${id}`} className="label">Gammalt avtal som ska avslutas</label>
      <select id={`transfer-old-${id}`} name="oldContractId" required className="input" value={selected} onChange={event => setSelected(event.target.value)}>
        <option value="">Välj avtal</option>
        {options.map(row => <option key={row.id} value={row.id}>{row.contractNumber} · {row.address} · tidigast {transferBounds(row, start).minimum}</option>)}
      </select>
    </div>
    <div key={selected}><label htmlFor={`transfer-date-${id}`} className="label">Godkänt slutdatum för det gamla avtalet</label>
      <input id={`transfer-date-${id}`} name="approvedEndDate" type="date" required className="input max-w-xs"
        min={bounds?.minimum} max={bounds?.maximum} defaultValue={bounds?.impossible ? "" : suggested} />
      {bounds?.impossible && <p role="alert">Avtalet slutar före tidigaste möjliga slutdag. Välj ett annat avtal.</p>}
      <p className="mt-1 text-sm text-stone-600">Slutdatumet ska följa det valda avtalets uppsägningstid och får vara tidigast dagen före det nya avtalets start. Båda avtalen kan gälla samtidigt under en övergång.</p>
    </div>
    <label key={selected + "-confirm"} className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" name="confirm" value="1" required className="mt-1 h-5 w-5 shrink-0" /><span>Jag har stämt av avtal och datum med hyresgästen. Planen sparas inför separat bekräftelse.</span></label>
  </>;
}
