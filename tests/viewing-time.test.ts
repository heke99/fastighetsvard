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
