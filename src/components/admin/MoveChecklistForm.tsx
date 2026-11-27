import { ActionForm } from "@/components/admin/ActionForm";
import { runMoveWorkflowAction } from "@/app/admin/move-workflow-actions";
import { moveChecklists, type MoveChecklistKind } from "@/lib/move-checklists";

export function MoveChecklistForm({ id, intent, version }: {
  id: string;
  intent: MoveChecklistKind;
  version: number;
}) {
  const label = intent === "move_in" ? "Slutför inflyttning" : "Slutför avflyttning";

  return (
    <details className="mt-2 min-w-52">
      <summary className="cursor-pointer font-medium text-brand-700">{label}</summary>
      <ActionForm action={runMoveWorkflowAction} submitLabel={label} className="mt-2 space-y-2">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="intent" value={intent} />
        <input type="hidden" name="version" value={version} />
        <fieldset className="space-y-1">
          <legend className="label">Checklista</legend>
          {Object.entries(moveChecklists[intent]).map(([name, text]) => (
            <label key={name} className="flex items-start gap-2 text-sm">
              <input type="checkbox" name={name} value="1" required className="mt-1" />
              <span>{text}</span>
            </label>
          ))}
        </fieldset>
      </ActionForm>
    </details>
  );
}
