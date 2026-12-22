export type TrialPerson = {
  id: string;
  name: string;
  email: string;
  optional: boolean;
  portal: boolean;
  shared?: boolean;
  homes: { property: string; building: string | null; address: string; label: string | null }[];
  imports: string[];
};
export type TrialDraft = { subject: string; body: string; channel: "email" | "portal" | "both" };
export type TrialScope = "direct" | "group";

export function trialBuildingKey(property: string, building: string) {
  return "building:" + encodeURIComponent(property) + ":" + encodeURIComponent(building);
}

export function filterTrial(rows: TrialPerson[], filter: string, search: string) {
  const term = search.trim().toLocaleLowerCase("sv");
  return rows.filter(row => {
    if (term && ![row.name, row.email, row.id].some(value => value.toLocaleLowerCase("sv").includes(term))) return false;
    return filter === "all" || (filter === "current" && row.homes.length > 0)
      || row.imports.some(id => filter === "import:" + id)
      || row.homes.some(home => filter === "property:" + home.property
        || (home.building && filter === trialBuildingKey(home.property, home.building)));
  });
}

export function trialSelection(current: string[], ids: string[], include: boolean, reset = false) {
  if (reset) return [];
  const selected = new Set(current);
  for (const id of ids) {
    if (include) selected.add(id);
    else selected.delete(id);
  }
  return [...selected];
}

export type TrialSummary = {
  id: string; paused: boolean; claimed: number; pending: number; processing: number;
  delivered: number; skipped: number; permanent: number; bounced: number; unknown: number; ageSeconds: number;
};
export type TrialControl = "status" | "pause" | "resume" | "delivered" | "temporary" | "permanent" | "bounced" | "unknown";

export type TrialReceipt = {
  id: string;
  personId: string;
  channel: "email" | "portal";
  status: string;
  attempts: number;
  history: { event: string; time: string; providerId?: string }[];
};
