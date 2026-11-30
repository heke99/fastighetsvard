import { afterEach, describe, expect, it, vi } from "vitest";
import {
  parseTenantCsv,
  parseTenantRent,
  previewTenantImport,
  runTenantImport,
  continueTenantImport,
  prepareTenantImportRows,
  signTenantImportPreview,
  verifyTenantImportPreview,
} from "@/lib/services/tenants";

const { previewImportRowsRecord, tenantImportJobCommand } = vi.hoisted(() => ({
  previewImportRowsRecord: vi.fn(), tenantImportJobCommand: vi.fn(),
}));
vi.mock("@/lib/repositories/tenant-import-records", () => ({
  findTenantPerson: vi.fn(), previewImportRowsRecord, tenantImportJobCommand,
}));
vi.mock("@/lib/repositories/tenant-operations", () => ({ registerExistingTenantCommand: vi.fn() }));

const headers = "firstName;lastName;unitNumber;contractStartDate;rent";
const simpleCsv = `${headers}\nAnna;Andersson;1101;2026-03-01;8 500,50`;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe("CSV för hyresgästimport", () => {
  it("läser BOM, citerade semikolon, citattecken och radbrytningar", () => {
    const csv = `\uFEFF${headers};externalCustomerId\r\nAnna;"von; ""Åker""";1101;2026-03-01;"8 500,50";"Kund\r\n1001"`;
    const result = parseTenantCsv(csv);
    expect(result.errors).toEqual([]);
    expect(result.rows).toEqual([{
      firstName: "Anna", lastName: 'von; "Åker"', unitNumber: "1101",
      contractStartDate: "2026-03-01", rent: "8 500,50", externalCustomerId: "Kund\r\n1001",
    }]);
  });

  it("läser kommaseparerad CSV med decimaltecknet i citattecken", () => {
    const csv = 'firstName,lastName,unitNumber,contractStartDate,rent\nAnna,Andersson,1101,2026-03-01,"8500,50"';
    expect(parseTenantCsv(csv).rows[0]?.rent).toBe("8500,50");
  });

  it("avvisar fel kolumnantal och dubbla rubriker före import", () => {
    expect(parseTenantCsv(`${simpleCsv};extra`).errors[0]).toContain("Antalet kolumner");
    expect(parseTenantCsv(`${headers};rent\nAnna;Andersson;1101;2026-03-01;8500;8500`).errors[0])
      .toContain("dubbla kolumnnamn");
  });

  it.each([["8 500,50", 8500.5], ["8\u00a0500,50", 8500.5], ["8500.50", 8500.5], ["8500", 8500]])(
    "tolkar hyran %s utan att tappa ören eller tusental",
    (input, expected) => expect(parseTenantRent(input)).toBe(expected),
  );

  it.each(["8 50", "8500 kr", "8 500,500", "8e3", "-8500", "0", "10000000000"])(
    "avvisar ogiltig eller tvetydig hyra %s",
    (input) => expect(parseTenantRent(input)).toBeUndefined(),
  );

  it("uses the same normalized source for one preview request and durable preparation", async () => {
    const results = [{ row: 1, status: "created", message: "OK" }, { row: 2, status: "error", message: "Ogiltig hyra." }];
    previewImportRowsRecord.mockResolvedValue(results);
    tenantImportJobCommand.mockResolvedValueOnce({ id: "job", processedRows: 0, complete: false })
      .mockResolvedValueOnce({ id: "job", processedRows: 2, complete: true, rowResults: results });
    const { rows } = parseTenantCsv(`${simpleCsv}\nBo;Berg;1102;2026-03-01;8 50`);
    expect(await previewTenantImport("org", rows, "actor")).toEqual(results);
    expect((await runTenantImport("org", rows, "actor")).results).toEqual(results);
    expect(previewImportRowsRecord).toHaveBeenCalledOnce();
    const normalized = previewImportRowsRecord.mock.calls[0][2];
    expect(normalized[0]).toMatchObject({ rent: 8500.5, inputError: null });
    expect(normalized[1]).toMatchObject({ rent: null, inputError: expect.stringContaining("Ogiltig hyra") });
    expect(tenantImportJobCommand.mock.calls[0][0]).toEqual({ organizationId: "org", actorUserId: "actor", command: "prepare", rows: normalized });
    expect(tenantImportJobCommand.mock.calls[1][0]).toEqual({ organizationId: "org", actorUserId: "actor", command: "batch", jobId: "job", expectedOffset: 0 });
  });

  it("reuses a durable lost-response checkpoint without starting another batch", async () => {
    const checkpoint = { id: "job", processedRows: 50, complete: false, rowResults: [{ row: 1, status: "created", message: "Avtal skapat." }] };
    tenantImportJobCommand.mockResolvedValue(checkpoint);
    const { rows } = parseTenantCsv(simpleCsv);
    expect((await runTenantImport("org", rows, "actor")).job).toBe(checkpoint);
    expect(tenantImportJobCommand).toHaveBeenCalledOnce();
    await continueTenantImport("org", "actor", "job", 50);
    expect(tenantImportJobCommand).toHaveBeenLastCalledWith({ organizationId: "org", actorUserId: "actor", command: "batch", jobId: "job", expectedOffset: 50 });
  });

  it("keeps transient failures retryable and preserves the job identity", async () => {
    tenantImportJobCommand.mockRejectedValueOnce(new Error("Tillfälligt databasfel"));
    await expect(continueTenantImport("org", "actor", "job", 50)).rejects.toThrow("Tillfälligt");
    expect(tenantImportJobCommand).toHaveBeenCalledWith({ organizationId: "org", actorUserId: "actor", command: "batch", jobId: "job", expectedOffset: 50 });
    await expect(continueTenantImport("org", "actor", "job", -1)).rejects.toThrow("Ogiltig");
    expect(tenantImportJobCommand).toHaveBeenCalledOnce();
  });

  it("rejects calendar rollover and bounds source size and row count before database work", () => {
    const { rows } = parseTenantCsv(simpleCsv.replace("2026-03-01", "2026-02-31"));
    expect(prepareTenantImportRows(rows)[0].inputError).toBe("Ogiltigt startdatum.");
    expect(parseTenantCsv("x".repeat(750001)).errors[0]).toContain("för stor");
    expect(parseTenantCsv(headers + "\n" + Array(2001).fill("Anna;Andersson;1101;2026-03-01;8500").join("\n")).errors[0]).toContain("2 000");
  });

  it("preserves row-level identity conflicts and does not swallow system errors", async () => {
    previewImportRowsRecord.mockResolvedValueOnce([{ row: 1, status: "error", message: "Olika personer" }])
      .mockRejectedValueOnce(new Error("Internt fel"));
    const { rows } = parseTenantCsv(simpleCsv);
    expect(await previewTenantImport("org", rows, "actor")).toEqual([{ row: 1, status: "error", message: "Olika personer" }]);
    await expect(previewTenantImport("org", rows, "actor")).rejects.toThrow("Internt fel");
  });
});

describe("bevis för importförhandsgranskning", () => {
  it("gäller bara samma CSV, organisation och operatör och slutar gälla efter 30 minuter", () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "tenant-import-test-key");
    vi.useFakeTimers();
    const signedAt = Date.parse("2026-11-27T12:00:00Z");
    vi.setSystemTime(signedAt);
    const proof = signTenantImportPreview("org", "staff", simpleCsv);
    expect(verifyTenantImportPreview(proof, "org", "staff", simpleCsv)).toBe(true);
    expect(verifyTenantImportPreview(proof, "org", "staff", simpleCsv.replace("8 500", "9 500"))).toBe(false);
    expect(verifyTenantImportPreview(proof, "other", "staff", simpleCsv)).toBe(false);
    expect(verifyTenantImportPreview(proof, "org", "other", simpleCsv)).toBe(false);
    vi.setSystemTime(signedAt + 30 * 60 * 1000 + 1);
    expect(verifyTenantImportPreview(proof, "org", "staff", simpleCsv)).toBe(false);
  });
});

it("FAD-044: changing the delimiter, row order or quoted content invalidates the signed preview",()=>{vi.stubEnv("SUPABASE_SECRET_KEY","tenant-import-test-key");const csv=simpleCsv+"\nBo;Berg;1102;2026-03-01;8000";const proof=signTenantImportPreview("org","staff",csv);for(const altered of [csv.replaceAll(";",","),csv.replace("Anna","Anne"),csv+"\n",csv.split("\n").slice(1).reverse().join("\n")])expect(verifyTenantImportPreview(proof,"org","staff",altered)).toBe(false);});
it("FAD-045: quoted line breaks and malformed numeric content never turn into a partial valid amount",()=>{const csv=headers+'\nAnna;"Berg\nÅker";1101;2026-03-01;"8500 kr"';const parsed=parseTenantCsv(csv);expect(parsed.errors).toEqual([]);expect(parsed.rows[0].lastName).toBe("Berg\nÅker");expect(parseTenantRent(parsed.rows[0].rent)).toBeUndefined();});
