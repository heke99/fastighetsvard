import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getImportUnitState, findTenantPerson } from "@/lib/repositories/tenant-import-records";
import { previewTenantImport, type TenantImportRow } from "@/lib/services/tenants";

const enabled = process.env.NEXT_PUBLIC_SUPABASE_URL?.startsWith("http://127.0.0.1:")
  && process.env.FAD_FIXTURE_ORG && process.env.FAD_FIXTURE_OWNER_EMAIL && process.env.SUPABASE_SECRET_KEY;

afterEach(() => vi.restoreAllMocks());

describe.skipIf(!enabled)("FAD154 real database request cost", () => {
  it("compares the prior per-row preflight with one complete scoped 500-row preview", async () => {
    const org = process.env.FAD_FIXTURE_ORG!;
    const local = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!);
    assert.equal(local.protocol, "http:");
    assert.equal(local.hostname, "127.0.0.1");
    const project = readFileSync("supabase/config.toml", "utf8").match(/^project_id = "(faddebo-ci-\d+-\d+-e2e)"$/m)?.[1];
    assert.ok(project, "Use the isolated disposable CI database");
    const admin = createClient(local.href, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
    const actor = await admin.from("User").select("id").eq("organizationId", org).eq("email", process.env.FAD_FIXTURE_OWNER_EMAIL!).single();
    expect(actor.error).toBeNull();
    assert.ok(actor.data?.id);
    const prefix = `fad154-${randomUUID()}`;
    const q = (value: string) => "'" + value.replaceAll("'", "''") + "'";
    const sql = (value: string) => execFileSync("docker", ["exec", `supabase_db_${project}`, "psql", "-U", "postgres", "-Atq", "-v", "ON_ERROR_STOP=1", "-c", value], { encoding: "utf8", timeout: 15000 }).trim();
    sql(`INSERT INTO public."Property" (id,"organizationId",name,address,city) VALUES (${q(prefix)},${q(org)},'Synthetic import cost','Testgatan','Teststad');
      INSERT INTO public."Unit" (id,"organizationId","propertyId","unitNumber",type,address,city)
      SELECT ${q(prefix)} || '-' || i,${q(org)},${q(prefix)},${q(prefix)} || '-' || i,'APARTMENT','Testgatan','Teststad' FROM generate_series(1,500) i;`);
    const rows: TenantImportRow[] = Array.from({ length: 500 }, (_, index) => ({
      firstName: "Synthetic", lastName: "Import", email: `${prefix}-${index}@example.invalid`,
      unitNumber: `${prefix}-${index + 1}`, contractStartDate: "2026-11-30", rent: "8500",
    }));
    const originalFetch = globalThis.fetch;
    const calls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      if (url.origin === local.origin && url.pathname.startsWith("/rest/v1/")) calls.push(url.pathname);
      return originalFetch(input, init);
    });
    try {
      // Execute the previous preflight's real per-row Unit/Contract/identity
      // reads, with the same fixtures and no business writes or test doubles.
      const beforeStart = performance.now();
      for (const row of rows) {
        const state = await getImportUnitState(org, row.unitNumber);
        expect(state.unit).not.toBeNull();
        expect(state.hasActiveContract).toBe(false);
        expect(await findTenantPerson(org, row)).toBeNull();
      }
      const previousMs = performance.now() - beforeStart;
      const previousCalls = calls.splice(0);
      expect(previousCalls).toHaveLength(1500);
      const afterStart = performance.now();
      const result = await previewTenantImport(org, rows, actor.data.id);
      const batchedMs = performance.now() - afterStart;
      expect(result).toHaveLength(500);
      expect(result.every(row => row.status === "created")).toBe(true);
      expect(calls).toEqual(["/rest/v1/rpc/preview_tenant_import_rows"]);
      expect(sql(`SELECT count(*) FROM public."Contract" WHERE "organizationId"=${q(org)} AND "unitId" LIKE ${q(prefix + "%")}`)).toBe("0");
      console.log("FAD154 measured preflight cost " + JSON.stringify({
        rows: 500, previousDatabaseRequests: previousCalls.length, batchedDatabaseRequests: calls.length,
        previousElapsedMs: Math.round(previousMs), batchedElapsedMs: Math.round(batchedMs),
        reducedDatabaseRequests: previousCalls.length - calls.length, businessWrites: 0,
      }));
    } finally {
      vi.restoreAllMocks();
      sql(`DELETE FROM public."Unit" WHERE "propertyId"=${q(prefix)} AND "organizationId"=${q(org)};
        DELETE FROM public."Property" WHERE id=${q(prefix)} AND "organizationId"=${q(org)};`);
    }
  }, 120000);
});
