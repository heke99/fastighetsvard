import { parse } from "csv-parse/sync";
import { describe, expect, it } from "vitest";
import { authReturnHref, authReturnPath, signupReturnPath } from "@/lib/auth-return";
import { reportCsv } from "@/lib/report-csv";

describe("return to an application after signup", () => {
  const application = "/lediga-bostader/objekt?ansok=1#ansokan";

  it("preserves the application through auth links and the default confirmation destination", () => {
    const registration = new URL(authReturnHref("/skapa-konto", application), "https://faddebo.se");

    expect(registration.searchParams.get("next")).toBe(application);
    expect(signupReturnPath("/mina-sidor", application)).toBe(application);
  });

  it("ignores external destinations from both the link and saved metadata", () => {
    for (const path of ["//example.org", "/\\example.org", "/\texample.org", "https://example.org"]) {
      expect(authReturnPath(path)).toBeUndefined();
      expect(signupReturnPath(path, path)).toBe("/mina-sidor");
    }
  });
});

describe("unit report CSV", () => {
  it("round-trips delimiters, quotes, line breaks and empty fields", () => {
    const rows = [
      ["Objekt", "Adress", "Hyra", "Kontrakt"],
      ['Bostad "Ängen"; lgh 1', "Gatan 1\r\nBoxholm", "9500", ""],
    ];
    const csv = reportCsv([rows[0], [rows[1][0], rows[1][1], 9500, null]]);

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(parse(csv, { bom: true, delimiter: ";", record_delimiter: "\r\n" })).toEqual(rows);
  });
});
