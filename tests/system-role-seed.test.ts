import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SYSTEM_ROLES } from "@/lib/permissions";

describe("system-role seed contract", () => {
  it("seeds exactly the current canonical role metadata and permission sets", () => {
    const seed = readFileSync("supabase/seed.sql", "utf8");
    const payload = seed.match(/\$system_roles\$\s*([\s\S]*?)\s*\$system_roles\$/)?.[1];
    expect(payload).toBeDefined();
    expect(JSON.parse(payload!)).toEqual(SYSTEM_ROLES);
  });
});
