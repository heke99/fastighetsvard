import { describe, expect, it, vi } from "vitest";
import { readAllRelationRows } from "@/lib/repositories/relation-pagination";

describe("complete admin relation pagination (FAD-185)", () => {
  it("reads all 1201 rows even when the server caps pages at 200", async () => {
    const rows = Array.from({ length: 1201 }, (_, i) => ({ id: String(i + 1).padStart(5, "0") }));
    const fetch = vi.fn(async (after: string | null) => ({
      data: rows.filter(row => after === null || row.id > after).slice(0, 200),
      error: null,
    }));
    expect(await readAllRelationRows(fetch)).toEqual({ data: rows, error: null });
    expect(fetch).toHaveBeenCalledTimes(8);
    expect(fetch).toHaveBeenLastCalledWith("01201");
  });

  it("does not present incomplete results after a later page fails", async () => {
    const error = { code: "57014" };
    const fetch = vi.fn(async (after: string | null) => after === null
      ? { data: [{ id: "1" }], error: null }
      : { data: null, error });
    expect(await readAllRelationRows(fetch)).toEqual({ data: null, error });
  });

  it("returns an empty relation", async () => {
    expect(await readAllRelationRows(async () => ({ data: [], error: null })))
      .toEqual({ data: [], error: null });
  });

  it("fails closed if the cursor cannot advance", async () => {
    await expect(readAllRelationRows(async () => ({ data: [{ id: "1" }], error: null })))
      .rejects.toThrow("did not advance");
  });
});

it("FAD185 rejects overlapping pages even when the last cursor advances", async () => {
  const fetch = vi.fn(async (after: string | null) => ({
    data: after === null ? [{ id: "a" }, { id: "b" }] : [{ id: "a" }, { id: "c" }],
    error: null,
  }));
  await expect(readAllRelationRows(fetch)).rejects.toThrow("did not advance");
  expect(fetch).toHaveBeenCalledTimes(2);
});
it("FAD148 rejects null pages instead of displaying incomplete history as complete", async () => {
  const fetch = vi.fn(async (after: string | null) => ({
    data: after === null ? [{ id: "a" }] : null, error: null,
  }));
  await expect(readAllRelationRows(fetch)).rejects.toThrow("no valid page");
});
it("FAD185 rejects duplicate or malformed identities within a page", async () => {
  for (const data of [[{ id: "a" }, { id: "a" }], [{ id: " " }]]) {
    await expect(readAllRelationRows(async () => ({ data, error: null }))).rejects.toThrow("invalid identity");
  }
});
