import { describe, expect, it } from "vitest";
import { formatStockholmDateTimeInput, parseStockholmDateTime } from "@/lib/stockholm-time";

describe("work order booking time", () => {
  it.each([
    ["2026-12-01T14:30", "2026-12-01T13:30:00.000Z"],
    ["2026-07-01T14:30", "2026-07-01T12:30:00.000Z"],
  ])("converts %s from Swedish time", (local, utc) => {
    expect(parseStockholmDateTime(local)?.toISOString()).toBe(utc);
    expect(formatStockholmDateTimeInput(utc)).toBe(local);
    expect(formatStockholmDateTimeInput(utc.slice(0, -1))).toBe(local);
  });

  it.each(["2026-03-29T02:30", "2026-10-25T02:30", "2026-02-30T12:00"])(
    "rejects an invalid or ambiguous local time (%s)",
    (local) => expect(() => parseStockholmDateTime(local)).toThrow(),
  );
});
