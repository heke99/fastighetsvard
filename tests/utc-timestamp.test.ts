import { describe, expect, it } from "vitest";
import { utcTimestampForClient } from "@/lib/utc-timestamp";

describe("UTC database timestamps at the client boundary", () => {
  it.each([
    ["2026-11-28T21:06:24.319", "2026-11-28T21:06:24.319Z"],
    ["2026-11-28 21:06:24.319", "2026-11-28T21:06:24.319Z"],
    ["2026-07-10T17:00:00", "2026-07-10T17:00:00.000Z"],
    ["2026-11-28T21:06:24.319Z", "2026-11-28T21:06:24.319Z"],
    ["2026-07-10T19:00:00+02:00", "2026-07-10T17:00:00.000Z"],
    ["2026-07-10T19:00:00+02", "2026-07-10T17:00:00.000Z"],
    ["2026-11-28T16:06:24.319-0500", "2026-11-28T21:06:24.319Z"],
  ])("preserves the absolute instant represented by %s", (value, expected) => {
    expect(utcTimestampForClient(value)).toBe(expected);
  });

  it.each([undefined, null, "", "invalid", "2026-11-28", "2026-13-28T21:06:24"])(
    "does not invent an expiry for invalid input %s", value => {
      expect(utcTimestampForClient(value)).toBeUndefined();
    },
  );
});
