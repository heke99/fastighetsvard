const textFields = ["q", "city", "area"];
const housingFields = ["rooms","balcony","patio","furnished","pets","student","senior"];
const commonFlags = ["elevator","accessible","storage","shortTerm","featured"];
const flags = new Set([...commonFlags,...housingFields.filter(f=>f!=="rooms")]);
const sorts = ["rent_asc","rent_desc","price_asc","price_desc","area_desc","move_in"];
export function normalizeSavedSearch(values: Record<string, unknown>) {
  const basePath = typeof values.basePath === "string" && ["/lokaler", "/till-salu", "/parkering", "/lediga-objekt"].includes(values.basePath)
    ? values.basePath : "/lediga-bostader";
  const criteria: Record<string,string> = {basePath};
  const sale = basePath === "/till-salu", parking = basePath === "/parkering", housing = !parking && !["/lokaler", "/lediga-objekt"].includes(basePath);
  const fields = [...textFields, ...(sale ? ["priceMin","priceMax"] : ["rentMin","rentMax"]),
    ...(parking ? [] : ["areaMin"]), ...(housing ? ["rooms","floorMin"] : []), "moveIn",
    ...(parking ? ["accessible","shortTerm"] : commonFlags), ...(housing ? housingFields.filter(f=>f!=="rooms") : []), "sort"];
  for (const field of fields) {
    const value = typeof values[field] === "string" ? (values[field] as string).trim() : "";
    if (!value) continue;
    if (flags.has(field)) { if (value==="1") criteria[field]=value; continue; }
    if (field==="sort") { if (sorts.includes(value) && !(sale && value.startsWith("rent_")) && !(!sale && value.startsWith("price_"))) criteria[field]=value; continue; }
    if (field==="moveIn") { const date = new Date(value+"T00:00:00Z"); if (/^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===value) criteria[field]=value; continue; }
    if (textFields.includes(field)) { criteria[field]=value.slice(0,200); continue; }
    if (/^-?\d+(?:\.\d+)?$/.test(value)) {
      const n = Number(value);
      if (!Number.isFinite(n) || Math.abs(n) > 1000000000 || (field !== "floorMin" && n < 0)) continue;
      if (field === "rooms" && (n < 1 || !Number.isInteger(n * 2))) continue;
      if (field === "floorMin" && !Number.isInteger(n)) continue;
      criteria[field] = String(n);
    }
  }
  return criteria;
}
export function validSearchRange(values: Record<string, unknown>) {
  const criteria = normalizeSavedSearch(values);
  const fields = criteria.basePath === "/till-salu" ? ["priceMin", "priceMax"] : ["rentMin", "rentMax"];
  if (fields.some(key => String(values[key] ?? "").trim() && (criteria[key] === undefined || !/^\d+(?:\.\d{1,2})?$/.test(String(values[key]).trim())))) return false;
  const [min, max] = fields.map(key => criteria[key]);
  return min === undefined || max === undefined || Number(min) <= Number(max);
}

export function isRetiredSavedSearch(criteria: Record<string, unknown>) { return criteria.basePath === "/till-salu" || criteria.basePath === "/parkering"; }
export function savedSearchHref(criteria: Record<string, string>) {
  if (isRetiredSavedSearch(criteria)) return "/lediga-objekt";
  const {basePath,...params}=normalizeSavedSearch(criteria);
  const query=new URLSearchParams(params).toString();
  return query ? `${basePath}?${query}` : basePath;
}
const labels: Record<string,string> = {q:"Fritext",city:"Ort",area:"Område",rentMin:"Hyra från",rentMax:"Hyra till",priceMin:"Pris från",priceMax:"Pris till",areaMin:"Minsta yta",rooms:"Minst antal rum",floorMin:"Lägsta våning",moveIn:"Tillträde senast",elevator:"Hiss",accessible:"Tillgänglighetsanpassad",parking:"Parkering",storage:"Förråd",shortTerm:"Korttidsavtal",balcony:"Balkong",patio:"Uteplats",furnished:"Möblerad",pets:"Husdjur tillåtna",student:"Studentbostad",senior:"Seniorboende",featured:"Endast utvalda objekt"};
const categoryLabels: Record<string, string> = {
  "/lediga-bostader": "Hyresbostäder",
  "/lokaler": "Lokaler",
  "/lediga-objekt": "Hyresbostäder och lokaler",
  "/till-salu": "Bostäder till salu",
  "/parkering": "Parkering",
};
const sortLabels: Record<string, string> = {
  rent_asc: "Lägsta hyra först",
  rent_desc: "Högsta hyra först",
  price_asc: "Lägsta pris först",
  price_desc: "Högsta pris först",
  area_desc: "Största yta först",
  move_in: "Tidigaste tillträde först",
};

export function describeSavedSearchFilter(key: string, value: string) {
  if (flags.has(key)) return labels[key];
  if (["rentMin","rentMax","priceMin","priceMax"].includes(key) && Number.isFinite(Number(value))) {
    return `${labels[key]}: ${Number(value).toLocaleString("sv-SE", { maximumFractionDigits: 2 })} kr`;
  }
  if (key === "areaMin" && Number.isFinite(Number(value))) {
    return `${labels[key]}: ${Number(value).toLocaleString("sv-SE")} m²`;
  }
  return `${labels[key]}: ${value}`;
}

export function describeSavedSearch(criteria: Record<string, unknown>) {
  if (isRetiredSavedSearch(criteria)) return "Sökningen är inte längre tillgänglig";
  const { basePath, sort, ...filters } = normalizeSavedSearch(criteria);
  const parts = [categoryLabels[basePath]];
  for (const [key, value] of Object.entries(filters)) {
    parts.push(describeSavedSearchFilter(key, value));
  }
  if (sort) parts.push(sortLabels[sort]);
  return parts.join(" · ");
}

/** A category switch permanently removes values unavailable in the new form. */
export function changeSavedSearchCategory(criteria: Record<string, unknown>, basePath: string) {
  return normalizeSavedSearch({ ...criteria, basePath });
}
export function savedSearchReceiptId(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  const id = (value as Record<string, unknown>).id;
  return typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id) ? id : undefined;
}
