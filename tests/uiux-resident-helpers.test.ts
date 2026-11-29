import { execFileSync } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import { viewingCalendar } from "@/lib/viewing-calendar";
import { contractorCalendarPeriod, contractorToday } from "@/lib/contractor-calendar";
import { invoiceDateRange, parsePortalInvoiceFilters } from "@/lib/portal-invoice-filters";
import { createInvoiceArchive, invoiceZip, INVOICE_ARCHIVE_MAX_BYTES } from "@/lib/invoice-download";

describe("portable viewing calendar", () => {
  const event = { uid: "booking-id", title: "Testvisning", startsAt: "2026-03-29T00:30:00", endsAt: "2026-03-29T01:30:00", location: "Testgatan 1", waitlisted: false };
  it("exports UTC instants through the Stockholm daylight saving boundary", () => {
    const calendar = viewingCalendar(event, new Date("2026-01-01T10:00:00Z"));
    expect(calendar).toContain("DTSTART:20260329T003000Z\r\n");
    expect(calendar).toContain("DTEND:20260329T013000Z\r\n");
    expect(calendar).toContain("DTSTAMP:20260101T100000Z\r\n");
    expect(calendar).toContain("STATUS:CONFIRMED\r\n");
    expect(calendar.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
  it("escapes text injection and folds Swedish text without breaking UTF-8", () => {
    const calendar = viewingCalendar({ ...event, title: "Åäö".repeat(60) + ", test;\\\r\nBEGIN:VALARM", waitlisted: true });
    const unfolded = calendar.replace(/\r\n /g, "");
    expect(unfolded).toContain("\\, test\\;\\\\\\nBEGIN:VALARM");
    expect(calendar).not.toContain("\r\nBEGIN:VALARM");
    expect(unfolded).toContain("STATUS:TENTATIVE");
    expect(unfolded).toContain("Din visningsplats är ännu inte bekräftad");
    expect(calendar.split("\r\n").every(line => Buffer.byteLength(line, "utf8") <= 75)).toBe(true);
    expect(calendar).not.toContain("\uFFFD");
  });
  it("refuses malformed instants, negative duration and injectable UIDs", () => {
    expect(() => viewingCalendar({ ...event, startsAt: "not-a-date" })).toThrow();
    expect(() => viewingCalendar({ ...event, endsAt: event.startsAt })).toThrow();
    expect(() => viewingCalendar({ ...event, uid: "bad\r\nUID:other" })).toThrow();
  });
});

describe("invoice period and archive", () => {
  it("normalizes filters and uses exclusive next-period boundaries", () => {
    expect(invoiceDateRange(parsePortalInvoiceFilters({ ar: "2026", manad: "12", status: "unpaid" }))).toEqual({ from: "2026-12-01", until: "2027-01-01" });
    expect(invoiceDateRange(parsePortalInvoiceFilters({ ar: "2024", manad: "02" }))).toEqual({ from: "2024-02-01", until: "2024-03-01" });
    expect(invoiceDateRange(parsePortalInvoiceFilters({ ar: "2026" }))).toEqual({ from: "2026-01-01", until: "2027-01-01" });
    expect(parsePortalInvoiceFilters({ ar: "bad", manad: "11", status: "__proto__" })).toEqual({ status: "all", year: "", month: "" });
    expect(invoiceDateRange(parsePortalInvoiceFilters({ manad: "11" }))).toBeNull();
  });
  it("produces a standard ZIP readable by an independent ZIP implementation with exact PDF bytes", () => {
    const first = Buffer.from("%PDF-1.7\nfirst invoice åäö\n%%EOF"), second = Buffer.from("%PDF-1.4\nsecond invoice\n%%EOF");
    const zip = invoiceZip([{ invoiceNumber: "../../2026/1", data: first }, { invoiceNumber: "2026-2", data: second }]);
    const decoded = JSON.parse(execFileSync("python3", ["-c", "import sys,io,zipfile,json,base64;z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()));assert z.testzip() is None;print(json.dumps({n:base64.b64encode(z.read(n)).decode() for n in z.namelist()}))"], { input: zip }).toString());
    expect(Object.keys(decoded)).toEqual(["1-______2026_1.pdf", "2-2026-2.pdf"]);
    expect(Object.values(decoded)).toEqual([first.toString("base64"), second.toString("base64")]);
  });
  it("caps concurrency and rejects a partial archive if any PDF fails", async () => {
    let active = 0, highest = 0;
    const download = vi.fn(async (url: string) => { active++; highest = Math.max(highest, active); await Promise.resolve(); active--; if (url === "failed") throw new Error("unavailable"); return Buffer.from("%PDF-1.7\n%%EOF"); });
    const invoices = Array.from({ length: 5 }, (_, index) => ({ invoiceNumber: String(index), pdfUrl: String(index) }));
    expect(await createInvoiceArchive(invoices, download)).toBeInstanceOf(Buffer);
    expect(highest).toBe(2);
    await expect(createInvoiceArchive([{ invoiceNumber: "1", pdfUrl: "ok" }, { invoiceNumber: "2", pdfUrl: "failed" }], download)).rejects.toThrow("unavailable");
  });
  it("rejects oversized and excessive selections", async () => {
    expect(() => invoiceZip([{ invoiceNumber: "huge", data: Buffer.alloc(INVOICE_ARCHIVE_MAX_BYTES) }])).toThrow("too_large");
    const download = vi.fn();
    await expect(createInvoiceArchive(Array.from({ length: 11 }, () => ({ invoiceNumber: "1", pdfUrl: "https://example.invalid/test" })), download)).rejects.toThrow("invalid");
    expect(download).not.toHaveBeenCalled();
  });
});

describe("contractor calendar periods", () => {
  it("uses Stockholm calendar days before and after daylight-saving changes", () => {
    expect(contractorToday(new Date("2026-02-28T23:30:00Z"))).toBe("2026-03-01");
    expect(contractorToday(new Date("2026-03-31T22:30:00Z"))).toBe("2026-04-01");
    const period = contractorCalendarPeriod({ month: "2026-03", day: "2026-03-29" });
    expect(period).toMatchObject({ day: "2026-03-29", firstWeekday: 6, next: "2026-04", previous: "2026-02" });
    expect(period.days).toHaveLength(31);
  });
  it("rejects impossible dates and malformed month parameters without throwing", () => {
    expect(contractorCalendarPeriod({ month: "2026-02", day: "2026-02-31" }).day).toBe("");
    expect(contractorCalendarPeriod({ month: "2026-03", day: "2026-03-99" }).day).toBe("");
    expect(contractorCalendarPeriod({ month: "2024-02", day: "2024-02-29" }).days).toHaveLength(29);
    expect(contractorCalendarPeriod({ month: "2026-13" }, new Date("2026-11-28T12:00:00Z")).month).toBe("2026-11");
  });
});
