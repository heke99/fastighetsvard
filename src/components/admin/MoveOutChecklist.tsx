import { randomUUID } from "node:crypto";
import { ActionForm } from "@/components/admin/ActionForm";
import { recordMoveOutStepAction, runMoveWorkflowAction } from "@/app/admin/move-workflow-actions";
import { moveChecklists } from "@/lib/move-checklists";
import type { MoveOutEvidence } from "@/lib/repositories/move-out-steps";
import { formatViewingDateTime } from "@/lib/viewing-time";

export function MoveOutChecklist({ id, version, due, editable, evidence }: {
  id: string;
  version: number;
  due: boolean;
  editable: boolean;
  evidence: MoveOutEvidence[];
}) {
  const steps = Object.entries(moveChecklists.move_out);
  const complete = steps.every(([step]) => evidence.some(saved => saved.step === step));

  return (
    <details className="mt-2">
      <summary className="min-h-11 cursor-pointer py-3 font-medium text-brand-700">Avflyttningens checklista</summary>
      <ul className="divide-y divide-stone-200">
        {steps.map(([step, title]) => {
          const saved = evidence.find(row => row.step === step);
          return <li key={step} className="space-y-2 py-3">
            <p className="font-medium">{title}</p>
            {saved ? <p className="text-xs text-stone-600">
              {saved.recordedBy} · {formatViewingDateTime(saved.recordedAt)}
              {saved.evidenceRef && <span className="block break-all">Underlag {saved.evidenceRef}</span>}
            </p> : <p className="text-xs text-stone-600">Ej registrerat</p>}
            {editable && <ActionForm key={saved?.revision ?? step} action={recordMoveOutStepAction} initialOperationId={randomUUID()}
              submitClassName="btn-secondary" submitLabel={saved ? "Uppdatera moment" : "Registrera utfört moment"} className="space-y-2">
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="step" value={step} />
              <input type="hidden" name="revision" value={saved?.revision ?? ""} />
              <label className="label">Underlagsreferens (valfri)
                <input name="evidenceRef" maxLength={200} defaultValue={saved?.evidenceRef ?? ""} className="input" />
              </label>
            </ActionForm>}
          </li>;
        })}
      </ul>
      {editable && (!due ? <p className="mt-2 text-xs text-stone-600">Avflyttningen kan slutföras från dagen efter sista hyresdagen.</p>
        : !complete ? <p className="mt-2 text-xs text-stone-600">Registrera alla moment innan du slutför avflyttningen.</p>
        : <ActionForm action={runMoveWorkflowAction} submitLabel="Slutför avflyttning" className="mt-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="version" value={version} />
          <input type="hidden" name="intent" value="move_out" />
        </ActionForm>)}
    </details>
  );
}
