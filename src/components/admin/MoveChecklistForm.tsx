import { ActionForm } from "@/components/admin/ActionForm";
import { runMoveWorkflowAction } from "@/app/admin/move-workflow-actions";
import { moveChecklists, type MoveChecklistKind } from "@/lib/move-checklists";

export function MoveChecklistForm({ id, intent, version, earlyMoveInDate }: {
  id: string;
  intent: MoveChecklistKind;
  version: number;
  earlyMoveInDate?: string;
}) {
  const label = intent === "move_in" ? "Slutför inflyttning" : "Slutför avflyttning";

  return (
    <details className="mt-2 min-w-0">
      <summary className="min-h-11 cursor-pointer py-3 font-medium text-brand-700">{label}</summary>
      <ActionForm key={`${id}:${version}`} action={runMoveWorkflowAction} submitLabel={label} className="mt-2 space-y-2">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="intent" value={intent} />
        <input type="hidden" name="version" value={version} />
        <fieldset className="space-y-1">
          <legend className="label">Checklista</legend>
          {Object.entries(moveChecklists[intent]).map(([name, text]) => (
            <label key={name} className="flex min-h-11 items-start gap-2 py-2 text-sm">
              <input type="checkbox" name={name} value="1" required className="mt-1 h-5 w-5 shrink-0" />
              <span>{text}</span>
            </label>
          ))}
        </fieldset>
        {intent === "move_in" && !earlyMoveInDate && <details>
          <summary className="min-h-11 cursor-pointer py-3">Efterregistrera en tidigare inflyttning</summary>
          <p>För dagens inflyttning lämnar du båda fälten tomma. En tidigare inflyttning måste ligga inom avtalsperioden.</p>
          <label className="label">Faktisk inflyttningsdag<input type="date" name="actualMoveInDate" className="input" /></label>
          <label className="label">Orsak till efterregistrering<textarea name="registrationReason" className="input" rows={2} minLength={5} maxLength={500} /></label>
        </details>}
        {intent === "move_in" && earlyMoveInDate && (
          <label className="block">
            <span className="label">Beslut om tidigare tillträde</span>
            <span className="block text-sm text-stone-700">Tillträde enligt avtalet är {earlyMoveInDate}. Dokumentera beslutet om du slutför inflyttningen idag.</span>
            <textarea name="earlyMoveInReason" className="input" rows={3} minLength={5} maxLength={500} required />
          </label>
        )}
      </ActionForm>
    </details>
  );
}
