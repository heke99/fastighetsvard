import { describe, expect, it } from "vitest";
import { parse } from "csv-parse/sync";
import { parsePage, parsePageSize } from "@/lib/pagination";
import { importErrorCsv, mapImportSource, parseImportSource, MAX_IMPORT_BYTES } from "@/lib/tenant-csv-ui";
import { readablePersonExport } from "@/lib/gdpr-readable-export";
import { withAuthFeedback } from "@/lib/auth-form-feedback";

describe("pagination input boundaries", () => {
  it("rejects ambiguous, negative, fractional and overflowing page inputs", () => {
    for (const input of [undefined, ["2", "3"], "-1", "0", "2.5", "2e2", " 2", "9999999999999999999", "21474837"]) expect(parsePage(input, 100)).toBe(1);
    expect(parsePage("21474836", 100)).toBe(21474836);
    expect(parsePage("2", 25)).toBe(2);
    expect(parsePageSize("100")).toBe(100);
    for (const input of [0, 51, 1000, "25.0", ["25"], undefined]) expect(parsePageSize(input)).toBe(50);
  });
});

const mapping = { firstName: "Förnamn", lastName: "Efternamn", unitNumber: "Objekt", contractStartDate: "Start", rent: "Hyra" };
describe("tenant CSV mapping retains canonical input and safely exports errors", () => {
  it("round-trips BOM, delimiter in quoted cells, embedded newline and quote without changing data", () => {
    const input = '\ufeffFörnamn,Efternamn,Objekt,Start,Hyra\r\n"Eva; Lisa","Rad\nTvå ""Test""",A-12,2027-01-01,8500';
    const source = parseImportSource(input);
    expect(source.error).toBeUndefined();
    const result = mapImportSource(source, mapping);
    expect(result.error).toBeUndefined();
    expect(parse(result.csv, { columns: true, delimiter: ";" })).toEqual([{ firstName: "Eva; Lisa", lastName: 'Rad\nTvå "Test"', unitNumber: "A-12", contractStartDate: "2027-01-01", rent: "8500" }]);
  });
  it("rejects missing, duplicate or malformed columns before any import can run", () => {
    expect(parseImportSource("a,a\n1,2").error).toBeTruthy();
    expect(parseImportSource('a,b\n"unterminated,2').error).toBeTruthy();
    expect(parseImportSource("å".repeat(MAX_IMPORT_BYTES / 2 + 1)).error).toContain("stor");
    const source = parseImportSource("Förnamn;Efternamn;Objekt;Start;Hyra\nEva;Test;A1;2027-01-01;8500");
    expect(mapImportSource(source, { ...mapping, rent: "missing" }).error).toContain("Månadshyra");
    expect(mapImportSource(source, { ...mapping, lastName: "Förnamn" }).error).toContain("bara kopplas");
  });
  it("preserves formula-like names for validation but escapes only downloaded error reports", () => {
    const source = parseImportSource("Förnamn;Efternamn;Objekt;Start;Hyra\n=SUM(1+1);Test;A1;2027-01-01;8500\nNormal;Test;A2;2027-01-01;8600");
    const mapped = mapImportSource(source, mapping).csv;
    expect(parse(mapped, { delimiter: ";" })[1][0]).toBe("=SUM(1+1)");
    const errors = parse(importErrorCsv(mapped, [{ row: 1, status: "error", message: "@unsafe" }, { row: 2, status: "success", message: "OK" }]), { delimiter: ";", bom: true });
    expect(errors).toHaveLength(2);
    expect(errors[1].slice(0, 3)).toEqual(["1", "'@unsafe", "'=SUM(1+1)"]);
  });
});

describe("complete readable personal data export", () => {
  it("renders all records and unknown fields as inert escaped text", () => {
    const data = { person: { firstName: '<img src=x onerror="alert(1)">', customValue: "&<'\"", optionalNotificationsEnabled: false }, messages: Array.from({ length: 1001 }, (_, i) => ({ id: `message-${i}`, body: `record-${i}` })), extraRecord: { newField: "retained" } };
    const html = readablePersonExport(data, new Date("2026-11-28T12:00:00Z"));
    expect(html).toContain("Meddelanden (1001)");
    expect(html).toContain("record-1000");
    expect(html).toContain("retained");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).not.toMatch(/<img|<script|<iframe/i);
    expect(html).toContain("Nej");
  });
  it("handles zoned and unzoned database timestamps consistently in Swedish time", () => {
    const exportAt = new Date("2026-11-28T12:00:00Z");
    const zoned = readablePersonExport({ createdAt: "2026-11-28T12:00:00+00:00" }, exportAt);
    const utc = readablePersonExport({ createdAt: "2026-11-28T12:00:00Z" }, exportAt);
    const unzoned = readablePersonExport({ createdAt: "2026-11-28T12:00:00" }, exportAt);
    expect(zoned).toBe(utc);
    expect(unzoned).toBe(utc);
    expect(zoned).toContain("13:00");
  });
});

describe("recoverable authentication form requests", () => {
  it("returns a useful error for transport failure and never changes submitted fields", async () => {
    const form = new FormData(); form.set("email", "person@example.invalid"); form.set("password", "a long private password");
    const response = await withAuthFeedback(async () => { throw new TypeError("Failed to fetch"); })({ status: "idle" }, form);
    expect(response.status).toBe("error");
    expect(response.message).toContain("finns kvar");
    expect(JSON.stringify(response)).not.toContain("private");
    expect(form.get("email")).toBe("person@example.invalid");
  });
  it.each(["NEXT_REDIRECT;replace;/mina-sidor;303;", "NEXT_HTTP_ERROR_FALLBACK;404"])("preserves framework navigation %s", async digest => {
    const signal = { digest };
    await expect(withAuthFeedback(async () => { throw signal; })({ status: "idle" }, new FormData())).rejects.toBe(signal);
  });
});
