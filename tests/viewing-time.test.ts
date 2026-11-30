import { describe, expect, it } from "vitest";
import { formatViewingDateTime } from "../src/lib/viewing-time";

describe("viewing schedule", () => {
  it.each([
    ["2026-01-10T17:00:00", "18:00"],
    ["2026-07-10T17:00:00Z", "19:00"],
    ["2026-07-10T17:00:00+02:00", "17:00"],
  ])("formats %s in Swedish local time on any server", (timestamp, expected) => {
    expect(formatViewingDateTime(timestamp)).toContain(expected);
  });
});

it("FAD-024: malformed historical values do not crash a viewing or message page",()=>{expect(formatViewingDateTime("invalid")).toBe("Tid saknas");expect(formatViewingDateTime(new Date(NaN))).toBe("Tid saknas");expect(formatViewingDateTime("2026-10-25T01:30:00Z")).toContain("02:30");});
