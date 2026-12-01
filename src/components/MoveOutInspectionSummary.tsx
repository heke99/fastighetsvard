import { inspectionActionLabels, moveOutInspectionLabels, type MoveOutInspection } from "@/lib/move-out-inspections";
import { formatViewingDateTime } from "@/lib/viewing-time";

export function MoveOutInspectionSummary({ inspection }: { inspection: MoveOutInspection }) {
  return <div className="min-w-0 space-y-1 text-sm">
    <p className="font-medium">{moveOutInspectionLabels[inspection.type]}</p>
    <p>{inspection.scheduledAt ? formatViewingDateTime(inspection.scheduledAt) : "Ingen tid bokad"}</p>
    {inspection.completedAt && <p>Genomförd {formatViewingDateTime(inspection.completedAt)}</p>}
    {inspection.history.length > 0 && <details>
      <summary className="min-h-11 cursor-pointer py-3">Bokningshistorik</summary>
      <ol className="space-y-1 text-xs text-stone-600">
        {inspection.history.map((item, index) => <li key={index}>
          {inspectionActionLabels[item.action]} {formatViewingDateTime(item.changedAt)}
          {item.scheduledAt && <span> · Besiktning {formatViewingDateTime(item.scheduledAt)}</span>}
          {!item.scheduledAt && item.previousAt && <span> · Tid som togs bort {formatViewingDateTime(item.previousAt)}</span>}
        </li>)}
      </ol>
    </details>}
  </div>;
}
