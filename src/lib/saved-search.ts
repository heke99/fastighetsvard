const textFields = ["q", "city", "area"];
const housingFields = ["rooms","balcony","patio","furnished","pets","student","senior"];
const commonFlags = ["elevator","accessible","parking","storage","shortTerm"];
const flags = new Set([...commonFlags,...housingFields.filter(f=>f!=="rooms")]);
const sorts = ["rent_asc","rent_desc","price_asc","price_desc","area_desc","move_in"];
export function normalizeSavedSearch(values: Record<string, unknown>) {
  const basePath = typeof values.basePath === "string" && ["/lokaler", "/till-salu", "/parkering"].includes(values.basePath)
    ? values.basePath : "/lediga-bostader";
  const criteria: Record<string,string> = {basePath};
  const sale = basePath === "/till-salu", parking = basePath === "/parkering", housing = !parking && basePath !== "/lokaler";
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
    if (/^-?\d+(?:\.\d+)?$/.test(value)) { const n=Number(value); if(Number.isFinite(n) && Math.abs(n)<=1000000000 && (field==="floorMin" || n>=0)) criteria[field]=String(n); }
  }
  return criteria;
}
export function savedSearchHref(criteria: Record<string, string>) {
  const {basePath,...params}=normalizeSavedSearch(criteria);
  const query=new URLSearchParams(params).toString();
  return query ? `${basePath}?${query}` : basePath;
}
const labels: Record<string,string> = {q:"Fritext",city:"Ort",area:"Område",rentMin:"Hyra från",rentMax:"Hyra till",priceMin:"Pris från",priceMax:"Pris till",areaMin:"Minsta yta",rooms:"Minst antal rum",floorMin:"Lägsta våning",moveIn:"Tillträde senast",elevator:"Hiss",accessible:"Tillgänglighetsanpassad",parking:"Parkering",storage:"Förråd",shortTerm:"Korttidsavtal",balcony:"Balkong",patio:"Uteplats",furnished:"Möblerad",pets:"Husdjur tillåtna",student:"Studentbostad",senior:"Seniorboende"};
export function describeSavedSearch(criteria: Record<string,unknown>) {
 return Object.entries(normalizeSavedSearch(criteria)).filter(([k])=>k!=="basePath" && k!=="sort").map(([k,v])=>flags.has(k)?labels[k]:`${labels[k]??k}: ${v}`).join(" · ");
}
