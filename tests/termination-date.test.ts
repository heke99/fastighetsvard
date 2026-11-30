import { describe, expect, it } from "vitest";
import { calculateEarliestEndDate } from "../src/lib/termination-date";

describe("termination date", () => {
  it.each([
    ["2026-10-31T22:59:00Z", "2027-01-31"],
    ["2026-10-31T23:01:00Z", "2027-02-28"],
    ["2026-07-31T22:15:00Z", "2026-11-30"],
  ])("uses the Stockholm month for %s", (instant, expected) => {
    expect(calculateEarliestEndDate(3, new Date(instant)).toISOString().slice(0, 10)).toBe(expected);
  });
});

it("FAD-039: Stockholm month rollover and leap-year end remain deterministic",()=>{expect(calculateEarliestEndDate(3,new Date("2027-11-30T22:59:59Z")).toISOString().slice(0,10)).toBe("2028-02-29");expect(calculateEarliestEndDate(3,new Date("2027-11-30T23:00:00Z")).toISOString().slice(0,10)).toBe("2028-03-31");});
