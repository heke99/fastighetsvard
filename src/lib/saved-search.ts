const commonSearchFields = [
  "q", "city", "area", "rentMin", "rentMax", "priceMin", "priceMax",
  "areaMin", "floorMin", "moveIn", "elevator", "accessible", "parking", "storage", "shortTerm", "sort",
];
const housingSearchFields = ["rooms", "balcony", "patio", "furnished", "pets", "student", "senior"];

export function normalizeSavedSearch(values: Record<string, unknown>) {
  const basePath = typeof values.basePath === "string" && ["/lokaler", "/till-salu", "/parkering"].includes(values.basePath)
    ? values.basePath
    : "/lediga-bostader";
  const criteria: Record<string, string> = { basePath };
  const fields = basePath === "/lokaler" || basePath === "/parkering"
    ? commonSearchFields
    : [...commonSearchFields, ...housingSearchFields];
  for (const field of fields) {
    const value = values[field];
    const trimmed = typeof value === "string" ? value.trim() : "";
    if (trimmed && (field !== "sort" || trimmed !== "latest")) criteria[field] = trimmed;
  }
  return criteria;
}

export function savedSearchHref(criteria: Record<string, string>) {
  const { basePath, ...params } = normalizeSavedSearch(criteria);
  const query = new URLSearchParams(params).toString();
  return query ? `${basePath}?${query}` : basePath;
}
