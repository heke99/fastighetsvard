import { randomUUID } from "node:crypto";
import { ReviewedDraftForm } from "@/components/admin/ReviewedDraftForm";
import { ActionForm } from "@/components/admin/ActionForm";
import { MoveOutInspectionSummary } from "@/components/MoveOutInspectionSummary";
import { scheduleMoveOutInspectionAction } from "@/app/admin/move-workflow-actions";
import { changeInspectionAction } from "@/app/admin/besiktningar/actions";
import { moveOutInspectionLabels, type InspectionAssignments, type MoveOutInspection } from "@/lib/move-out-inspections";
import { formatStockholmDateTimeInput } from "@/lib/stockholm-time";

export function MoveOutInspections({ terminationId, version, inspections, editable, onlyType, assignments }: {
  terminationId: string;
  version: number;
  inspections: MoveOutInspection[];
  editable: boolean;
  onlyType?: MoveOutInspection["type"];
  assignments?: InspectionAssignments;
}) {
  return <details className="mt-2" open={Boolean(onlyType)}>
    <summary className="min-h-11 cursor-pointer py-3 font-medium text-brand-700">Avflyttningsbesiktningar</summary>
    <ul className="divide-y divide-stone-200">
      {Object.entries(moveOutInspectionLabels).map(([type, label]) => {
        if (onlyType && type !== onlyType) return null;
        const assignment = assignments?.assignments.find(item => item.terminationId === terminationId && item.type === type);
        const inactive = assignment?.inspectorUserId && !assignments?.inspectors.some(item => item.id === assignment.inspectorUserId);
        const inspection = inspections.find(item => item.type === type);
        const scheduling = inspection?.scheduledAt ? "reschedule" : "book";
        return <li key={type} className="space-y-2 py-3">
          {inspection ? <MoveOutInspectionSummary inspection={inspection} /> : <p className="font-medium">{label}</p>}
          {assignment?.protocolText && <p className="max-w-md whitespace-pre-wrap break-words">Protokoll · {assignment.protocolText}</p>}
          {editable && !inspection?.completedAt && <>
            {assignments && (assignments.inspectors.length || assignment?.inspectorUserId
              ? <ActionForm key={`${type}:assign:${version}`} action={changeInspectionAction} submitLabel="Spara tilldelning" submitClassName="btn-secondary">
                <input type="hidden" name="terminationId" value={terminationId} />
                <input type="hidden" name="version" value={version} />
                <input type="hidden" name="type" value={type} />
                <input type="hidden" name="intent" value="assign" />
                <label className="label">Besiktningsman för {label.toLowerCase()}
                  <select name="inspectorId" className="input" defaultValue={assignment?.inspectorUserId ?? ""}>
                    <option value="">Ej tilldelad</option>
                    {inactive && <option disabled value={assignment?.inspectorUserId ?? ""}>Inte längre tillgänglig</option>}
                    {assignments.inspectors.map(person => <option key={person.id} value={person.id}>{person.email}</option>)}
                  </select>
                </label>
              </ActionForm>
              : <p>Ingen aktiv besiktningsman att tilldela.</p>)}
            <ReviewedDraftForm key={`${terminationId}:${type}`} revision={version}
              current={formatStockholmDateTimeInput(inspection?.scheduledAt) ?? "Ej bokad"} action={scheduleMoveOutInspectionAction} initialOperationId={randomUUID()}
              submitLabel={scheduling === "book" ? "Boka besiktning" : "Boka om besiktning"} submitClassName="btn-secondary">
              <input type="hidden" name="terminationId" value={terminationId} />
              <input type="hidden" name="version" value={version} />
              <input type="hidden" name="type" value={type} />
              {onlyType && <input type="hidden" name="assigned" value="1" />}
              <input type="hidden" name="intent" value={scheduling} />
              <label className="label">Datum och tid (svensk tid)
                <input required type="datetime-local" name="scheduledAt" className="input" defaultValue={formatStockholmDateTimeInput(inspection?.scheduledAt)} />
              </label>
            </ReviewedDraftForm>
            {inspection?.scheduledAt && <ActionForm key={`${terminationId}:${type}:cancel:${version}`} action={scheduleMoveOutInspectionAction}
              initialOperationId={randomUUID()} submitLabel="Avboka besiktning" submitClassName="btn-secondary">
              <input type="hidden" name="terminationId" value={terminationId} />
              <input type="hidden" name="version" value={version} />
              <input type="hidden" name="type" value={type} />
              {onlyType && <input type="hidden" name="assigned" value="1" />}
              <input type="hidden" name="intent" value="cancel" />
              <label className="flex min-h-11 items-center gap-2">
                <input type="checkbox" name="confirmCancel" value="yes" required /> Bekräfta avbokning
              </label>
            </ActionForm>}
          </>}
        </li>;
      })}
    </ul>
  </details>;
}
