import { parse } from "csv-parse/browser/esm/sync";
import { reportCsv } from "@/lib/report-csv";

export const TENANT_IMPORT_FIELDS = [
  ["firstName", "Förnamn", true], ["lastName", "Efternamn", true], ["unitNumber", "Objektsnummer", true],
  ["contractStartDate", "Avtalsstart (ÅÅÅÅ-MM-DD)", true], ["rent", "Månadshyra", true],
  ["email", "E-post", false], ["phone", "Telefon", false], ["personalNumber", "Personnummer", false],
  ["contractNumber", "Avtalsnummer", false], ["externalCustomerId", "Externt kund-ID", false], ["externalSystem", "Externt system", false],
] as const;
export const MAX_IMPORT_BYTES = 750_000;
export const TENANT_IMPORT_TEMPLATE = reportCsv([
  TENANT_IMPORT_FIELDS.map(([key]) => key),
  ["Exempel", "Testperson", "BYT-TILL-OBJEKTSNUMMER", "2027-01-01", "8500", "testperson@example.invalid", "", "", "", "", ""],
]);
const correctionMarker = "FaddeBoEscapedV1";

export function parseImportSource(source: string): { headers: string[]; rows: string[][]; error?: string } {
  if (!source.trim()) return { headers: [], rows: [] };
  if (new TextEncoder().encode(source).length > MAX_IMPORT_BYTES) return { headers: [], rows: [], error: "Filen är för stor. Dela upp den i filer mindre än 750 kB." };
  const candidates: { headers: string[]; rows: string[][] }[] = [];
  for (const delimiter of [";", ","]) {
    try {
      const [headers = [], ...rows] = parse(source, { bom: true, skip_empty_lines: true, trim: true, delimiter }) as string[][];
      if (headers.length > 1 && new Set(headers).size === headers.length && headers.every(Boolean)) candidates.push({ headers, rows });
    } catch { /* Try the other supported delimiter. */ }
  }
  const result = candidates.sort((a,b) => b.headers.length - a.headers.length)[0];
  // Decode only fields marked by our own versioned error export. Ordinary
  // apostrophes, including a literal leading apostrophe before +46, survive.
  if (result && result.headers[0] === "Datarad" && result.headers[1] === "Fel"
      && result.headers.at(-1) === correctionMarker) {
    result.headers.pop();
    for (const row of result.rows) {
      const flags = row.pop() ?? "";
      if (!/^v1:(?:[0-9]+(?:,[0-9]+)*)?$/.test(flags)) {
        return { headers: [], rows: [], error: "Rättningsfilens markering saknas eller är skadad." };
      }
      for (const field of new Set(flags.slice(3).split(",").filter(Boolean))) {
        const pos = Number(field) + 2;
        if (/^'(?:[\t\r\n]|\s*[=+@-])/u.test(row[pos] ?? "")) row[pos] = row[pos].slice(1);
      }
    }
  }
  return result ?? { headers: [], rows: [], error: "Filen kunde inte läsas. Kontrollera rubrikrad, citattecken och lika många kolumner på varje rad." };
}
export function mapImportSource(source: ReturnType<typeof parseImportSource>, mapping: Record<string, string>) {
  const missing = TENANT_IMPORT_FIELDS.filter(([key,,required]) => required && !source.headers.includes(mapping[key]));
  if (missing.length) return { csv: "", error: `Välj kolumn för: ${missing.map(([,label]) => label).join(", ")}.` };
  const selected = TENANT_IMPORT_FIELDS.filter(([key]) => source.headers.includes(mapping[key]));
  if (new Set(selected.map(([key]) => mapping[key])).size !== selected.length) return { csv: "", error: "Varje källkolumn får bara kopplas till ett fält." };
  // Preserve exact values for canonical validation; spreadsheet formula escaping is only for downloaded reports.
  const quote = (value: string) => `"${value.replaceAll('"','""')}"`;
  const csv = [selected.map(([key]) => key), ...source.rows.map(row => selected.map(([key]) => row[source.headers.indexOf(mapping[key])] ?? ""))]
    .map(row => row.map(quote).join(";")).join("\r\n");
  if (new TextEncoder().encode(csv).length > MAX_IMPORT_BYTES) return { csv: "", error: "Det mappade innehållet är för stort. Dela upp filen." };
  return { csv, error: undefined };
}
export function importErrorCsv(csv: string, results: Array<{row: number; status: string; message: string}>) {
  const source = parseImportSource(csv);
  return reportCsv([["Datarad", "Fel", ...source.headers, correctionMarker], ...results.filter(result => result.status === "error")
    .map(result => {
      const row = source.rows[result.row - 1] ?? source.headers.map(() => "");
      const escaped = row.flatMap((field, i) => /^(?:[\t\r\n]|\s*[=+@-])/u.test(field) ? [i] : []);
      return [result.row, result.message, ...row, "v1:" + escaped.join(",")];
    })]);
}
