import { describe, expect, it } from "vitest";
import { formatListingDeadline, listingDeadline } from "../src/lib/listing-deadline";

describe("listing deadline", () => {
  it.each([
    ["2026-03-28", "22"],
    ["2026-03-29", "21"],
    ["2026-10-24", "21"],
    ["2026-10-25", "22"],
  ])("closes at the end of %s in Stockholm", (date, utcHour) => {
    const deadline = `${date}T${utcHour}:59:59.999`;
    expect(listingDeadline(date)).toBe(`${deadline}Z`);
    expect(formatListingDeadline(deadline)).toBe(date);
  });

  it("rejects invalid calendar dates", () => {
    expect(() => listingDeadline("2026-02-30")).toThrow("giltigt datum");
  });
});
