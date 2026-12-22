import "server-only";
import { createHash } from "node:crypto";
import { reportQuery, type ReportFilters, type ReportSnapshot } from "./report-workspace";

// Compare the applied filters and the ordered aggregates, independent of
// the current page and the timestamp of the second read. Permissions are
// always rechecked by the export route and the RPC.
export function reportSelection(filters: ReportFilters, snapshot: ReportSnapshot) {
  return createHash("sha256").update(JSON.stringify([
    reportQuery(filters), snapshot.from, snapshot.to, snapshot.previousFrom, snapshot.previousTo,
    snapshot.property, snapshot.occupancyReferenceDay, snapshot.total, snapshot.groups, snapshot.detailRevision,
  ])).digest("hex");
}
