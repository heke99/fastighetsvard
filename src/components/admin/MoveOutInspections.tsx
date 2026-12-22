import { randomUUID } from "node:crypto";
import { ReviewedDraftForm } from "@/components/admin/ReviewedDraftForm";
import { ActionForm } from "@/components/admin/ActionForm";
import { MoveOutInspectionSummary } from "@/components/MoveOutInspectionSummary";
import { scheduleMoveOutInspectionAction } from "@/app/admin/move-workflow-actions";
import { moveOutInspectionLabels, type MoveOutInspection } from "@/lib/move-out-inspections";
import { formatStockholmDateTimeInput } from "@/lib/stockholm-time";

export function MoveOutInspections({ terminationId, version, inspections, editable }: {
  terminationId: string;
  version: number;
  inspections: MoveOutInspection[];
  editable: boolean;
}) {
  return <details className="mt-2">
    <summary className="min-h-11 cursor-pointer py-3 font-medium text-brand-700">Avflyttningsbesiktningar</summary>
    <ul className="divide-y divide-stone-200">
      {Object.entries(moveOutInspectionLabels).map(([type, label]) => {
        const inspection = inspections.find(item => item.type === type);
        const scheduling = inspection?.scheduledAt ? "reschedule" : "book";
        return <li key={type} className="space-y-2 py-3">
          {inspection ? <MoveOutInspectionSummary inspection={inspection} /> : <p className="font-medium">{label}</p>}
          {editable && !inspection?.completedAt && <>
            <ReviewedDraftForm key={`${terminationId}:${type}`} revision={inspection?.scheduledAt ?? ""}
              current={formatStockholmDateTimeInput(inspection?.scheduledAt) ?? "Ej bokad"} action={scheduleMoveOutInspectionAction} initialOperationId={randomUUID()}
              submitLabel={scheduling === "book" ? "Boka besiktning" : "Boka om besiktning"} submitClassName="btn-secondary">
              <input type="hidden" name="terminationId" value={terminationId} />
              <input type="hidden" name="version" value={version} />
              <input type="hidden" name="type" value={type} />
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
