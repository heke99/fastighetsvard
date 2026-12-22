const names: Record<string, string> = {
  besiktningar: "Mina besiktningar",
  intresseanmalningar: "Intresseanmälningar", omflyttningar: "Interna omflyttningar",
  fastigheter: "Fastigheter", objekt: "Objekt", annonser: "Annonser", hyresgaster: "Hyresgäster och personer",
  ansokningar: "Ansökningar", visningar: "Visningar", avtal: "Avtal", uppsagningar: "Uppsägningar", fakturor: "Fakturor",
  felanmalan: "Felanmälningar", arbetsorder: "Arbetsorder", entreprenorer: "Entreprenörer", installningar: "Systeminställningar",
  integrationer: "Integrationer", webhooks: "Webhooks", "api-nycklar": "API-nycklar", anvandare: "Användare och roller",
  roller: "Roller", rapporter: "Rapporter", revisionslogg: "Revisionslogg", meddelanden: "Meddelanden", sok: "Sök",
  ny: "Skapa", import: "Import", gallring: "Gallringsöversyn", forhandsvisning: "Förhandsgranskning", signering: "Signeringsunderlag",
};
const detailKeys: Record<string, string> = {
  fastigheter: "fastighet", objekt: "objekt", annonser: "hantera", avtal: "avtal", fakturor: "faktura",
  felanmalan: "arende", arbetsorder: "order", entreprenorer: "entreprenor", anvandare: "anvandare", "api-nycklar": "nyckel",
};

export function adminBreadcrumbEntries(pathname: string, search = "") {
  if (pathname === "/admin") return [];
  const segments = pathname.split("/").filter(Boolean), query = new URLSearchParams(search);
  const domain = segments[1], detailKey = detailKeys[domain];
  const entries: { label: string; href: string }[] = [{ label: "Översikt", href: "/admin" }];
  segments.slice(1).forEach((segment, index) => {
    const isQueryDetail = index === 1 && detailKey && !names[segment];
    entries.push({
      label: names[segment] ?? (domain === "hyresgaster" ? "Personkort" : "Detaljer"),
      href: isQueryDetail ? `/admin/${domain}?${new URLSearchParams({ [detailKey]: segment })}` : `/${segments.slice(0, index + 2).join("/")}`,
    });
  });
  if (segments.length === 2 && (query.get("vy") === "ny" || (detailKey && query.get(detailKey)))) {
    const listQuery = new URLSearchParams(query); listQuery.delete("vy"); listQuery.delete("kopiera");
    if (detailKey) listQuery.delete(detailKey);
    entries[entries.length - 1].href = `${pathname}${listQuery.size ? `?${listQuery}` : ""}`;
    entries.push({ label: query.get("vy") === "ny" ? query.has("kopiera") ? "Kopiera till utkast" : "Skapa" : "Detaljer", href: pathname });
  }
  return entries;
}
