"use client";

import { useState, type ComponentProps } from "react";
import { ActionForm } from "./ActionForm";

type Props = ComponentProps<typeof ActionForm> & { revision: string | number; current: string };

/** Keep the original hidden fields and visible defaults together on server refresh. */
export function ReviewedDraftForm({ revision, current, ...props }: Props) {
  const [base, setBase] = useState<{ revision: Props["revision"]; fields: Props["children"] }>();
  const [reset, setReset] = useState(0);
  const conflict = base !== undefined && base.revision !== revision;
  function begin() {
    if (!base) setBase({ revision, fields: props.children });
  }
  return <div onChangeCapture={begin} onInputCapture={begin}>
    {conflict && <div role="alert" className="space-y-2 rounded-lg bg-amber-50 p-3 text-sm">
      <p>Uppgifterna har ändrats. Ditt utkast visas nedan. Aktuellt värde · {current}</p>
      <button type="button" className="btn-secondary" onClick={() => { setBase(undefined); setReset(n => n + 1); }}>
        Kasta utkastet och hämta aktuella värden
      </button>
    </div>}
    <ActionForm {...props} key={reset} submitDisabled={conflict || props.submitDisabled}
      action={async (previous, form) => {
        if (conflict) return { status: "error", message: "Granska de ändrade uppgifterna först." };
        const result = await props.action(previous, form);
        if (result.status === "success") setBase(undefined);
        return result;
      }}>
      {conflict ? base.fields : props.children}
    </ActionForm>
  </div>;
}
