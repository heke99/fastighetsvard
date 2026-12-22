import { MAX_IMPORT_BYTES, MAX_IMPORT_ROWS, importSourceError } from "./tenant-import-limits";
import { parse } from "csv-parse/browser/esm/sync";
import { reportCsv } from "@/lib/report-csv";

export const TENANT_IMPORT_FIELDS = [
  ["firstName", "Förnamn", true], ["lastName", "Efternamn", true], ["unitNumber", "Objektsnummer", true],
  ["contractStartDate", "Avtalsstart (ÅÅÅÅ-MM-DD)", true], ["rent", "Månadshyra", true],
  ["propertyId", "Fastighets-ID", false], ["email", "E-post", false], ["phone", "Telefon", false], ["personalNumber", "Personnummer", false],
  ["contractNumber", "Avtalsnummer", false], ["externalCustomerId", "Externt kund-ID", false], ["externalSystem", "Externt system", false],
  ["contractEndDate", "Avtalsslut", false], ["deposit", "Deposition", false], ["noticePeriodMonths", "Uppsägningstid (månader)", false],
  ["partyRole", "Avtalspart", false],
] as const;
export { MAX_IMPORT_BYTES };

export function decodeImportFile(bytes: ArrayBuffer, encoding: "utf-8" | "windows-1252") {
  return new TextDecoder(encoding, { fatal: true }).decode(bytes);
}

const aliases: Record<string, string[]> = {
  unitNumber: ["Objekt", "Objektnummer"], contractStartDate: ["Avtalsstart", "Start"],
  contractEndDate: ["Slutdatum"], noticePeriodMonths: ["Uppsägningstid"],
  rent: ["Hyra"], email: ["Epost", "Mejl"], phone: ["Telefonnummer", "Mobil"],
  externalCustomerId: ["Kundnummer", "Kund-ID"], externalSystem: ["Källsystem"],
};

export function suggestImportMapping(headers: string[]): Record<string, string> {
  const normalize = (value: string) => value.trim().toLowerCase();
  return Object.fromEntries(TENANT_IMPORT_FIELDS.map(([key,label]) => {
    const names = [key,label,...(aliases[key] ?? [])].map(normalize);
    const matches = headers.filter(header => names.includes(normalize(header)));
    return [key, matches.length === 1 ? matches[0] : ""];
  }));
}
export const TENANT_IMPORT_TEMPLATE = reportCsv([
  TENANT_IMPORT_FIELDS.map(([key]) => key),
  ["Exempel", "Testperson", "BYT-TILL-OBJEKTSNUMMER", "2027-01-01", "8500", "", "testperson@example.invalid", "", "", "", "", "", "", "", "", ""],
]);
const correctionMarker = "FaddeBoEscapedV1";

export function parseImportSource(source: string): { headers: string[]; rows: string[][]; error?: string } {
  if (!source.trim()) return { headers: [], rows: [] };
  const error = importSourceError(source);
  if (error) return { headers: [], rows: [], error };
  const candidates: { headers: string[]; rows: string[][] }[] = [];
  for (const delimiter of [";", ","]) {
    try {
      const [headers = [], ...rows] = parse(source, { bom: true, skip_empty_lines: true, trim: true, delimiter }) as string[][];
      if (headers.length > 1 && new Set(headers).size === headers.length && headers.every(Boolean)) candidates.push({ headers, rows });
    } catch { /* Try the other supported delimiter. */ }
  }
  const result = candidates.sort((a,b) => b.headers.length - a.headers.length)[0];
  if (result) {
    const error = importSourceError(source, result.rows.length);
    if (error) return { headers: [], rows: [], error };
    const controls = ["Datarad", "Fel", correctionMarker];
    if (controls.some(field => result.headers.includes(field)) &&
        !(result.headers[0] === controls[0] && result.headers[1] === controls[1] && result.headers.at(-1) === correctionMarker)) {
      return { headers: [], rows: [], error: "Rättningsfilen är ofullständig. Behåll Datarad, Fel och den sista kontrollkolumnen." };
    }
  }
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
  const error = importSourceError(csv, source.rows.length);
  if (error) return { csv: "", error };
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

type ErrorRow = {row: number; status: string; message: string};
type CorrectionPlan = {parts: string[]; compact: boolean; error?: string};

/** Keep rows atomic. Never offer an incomplete set or a file the wizard refuses. */
export function importCorrectionPlan(csv: string, results: ErrorRow[]): CorrectionPlan {
  const source = parseImportSource(csv);
  const errors = results.filter(result => result.status === "error");
  if (source.error || !errors.length) return {parts: [], compact: false, error: source.error};
  const report = importErrorCsv(csv, errors);
  const records = parse(report, { delimiter: ";", bom: true }) as string[][];
  const header = reportCsv([records[0]]);
  const encoder = new TextEncoder();
  const size = (text: string) => encoder.encode(text).length;
  const quotedSize = (row: string[]) => size(row.map(value => '"' + value.replaceAll('"','""') + '"').join(";"));
  const parts: string[] = [];
  let compact = false;
  const headerBytes = size(header), mappedHeaderBytes = quotedSize(source.headers);
  let lines = [header], bytes = headerBytes, mapped = mappedHeaderBytes;
  function flush() {
    if (lines.length > 1) parts.push(lines.join("\r\n"));
    lines = [header]; bytes = headerBytes; mapped = mappedHeaderBytes;
  }
  for (const [index, result] of errors.entries()) {
    const row = source.rows[result.row - 1];
    const unavailable = {
      parts: [], compact: false,
      error: `Rättningsfilen kan inte skapas utan dataförlust. Rätta datarad ${result.row} i originalfilen och granska igen.`,
    };
    if (!row) return unavailable;
    const record = records[index + 1];
    const line = reportCsv([record]).slice(1);
    const extra = size(line) + 2;
    const mappedExtra = quotedSize(row) + 2;
    if (bytes + extra > MAX_IMPORT_BYTES || mapped + mappedExtra > MAX_IMPORT_BYTES || lines.length > MAX_IMPORT_ROWS) flush();
    if (mapped + mappedExtra > MAX_IMPORT_BYTES) return unavailable;
    if (bytes + extra > MAX_IMPORT_BYTES) {
      // A single row cannot be split. Drop report metadata only if the
      // spreadsheet-safe serialization still round-trips every original value.
      const minimal = reportCsv([source.headers, row]);
      const parsed = parseImportSource(minimal);
      if (parsed.error || parsed.rows.length !== 1 || parsed.headers.length !== source.headers.length ||
          source.headers.some((field,i) => field !== parsed.headers[i] || row[i] !== parsed.rows[0][i])) return unavailable;
      parts.push(minimal);
      compact = true;
      continue;
    }
    lines.push(line);
    bytes += extra;
    mapped += mappedExtra;
  }
  flush();
  return {parts, compact};
}

export function importErrorCsvParts(csv: string, results: ErrorRow[]): string[] {
  return importCorrectionPlan(csv, results).parts;
}
