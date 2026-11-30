import { afterEach, describe, expect, it, vi } from "vitest";
import {
  parseTenantCsv,
  parseTenantRent,
  previewTenantImport,
  runTenantImport,
  signTenantImportPreview,
  verifyTenantImportPreview,
} from "@/lib/services/tenants";

const { findTenantPerson, getImportUnitState, registerExistingTenantCommand } = vi.hoisted(() => ({
  findTenantPerson: vi.fn(),
  getImportUnitState: vi.fn(),
  registerExistingTenantCommand: vi.fn(),
}));

vi.mock("@/lib/repositories/tenant-import-records", () => ({
  TenantIdentityConflictError: class extends Error {
    constructor() {
      super("Olika personer");
    }
  },
  findTenantPerson,
  getImportUnitState,
  createImportJobRecord: async () => ({ id: "job" }),
  finishImportJobRecord: vi.fn(),
}));
vi.mock("@/lib/repositories/tenant-operations", () => ({ registerExistingTenantCommand }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));

const headers = "firstName;lastName;unitNumber;contractStartDate;rent";
const simpleCsv = `${headers}\nAnna;Andersson;1101;2026-03-01;8 500,50`;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.clearAllMocks();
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

  it("validerar samma belopp i förhandsgranskning och i den beständiga importen", async () => {
    getImportUnitState.mockResolvedValue({ unit: { id: "unit" }, hasActiveContract: false });
    findTenantPerson.mockResolvedValue(null);
    registerExistingTenantCommand.mockResolvedValue({ contract: { id: "contract", contractNumber: "A-1" }, person: { id: "person" } });
    const { rows } = parseTenantCsv(`${simpleCsv}\nBo;Berg;1102;2026-03-01;8 50`);
    const preview = await previewTenantImport("org", rows);
    const result = await runTenantImport("org", rows);
    expect(preview.map((row) => row.status)).toEqual(["created", "error"]);
    expect(result.results.map((row) => row.status)).toEqual(["created", "error"]);
    expect(registerExistingTenantCommand).toHaveBeenCalledTimes(1);
    expect(registerExistingTenantCommand).toHaveBeenCalledWith(expect.objectContaining({ rent: 8500.5 }));
  });

  it("visar en identitetskonflikt på rätt rad utan att dölja andra systemfel", async () => {
    const { TenantIdentityConflictError } = await import("@/lib/repositories/tenant-import-records");
    getImportUnitState.mockResolvedValue({ unit: { id: "unit" }, hasActiveContract: false });
    findTenantPerson.mockRejectedValueOnce(new TenantIdentityConflictError());
    findTenantPerson.mockRejectedValueOnce(new Error("Internt fel"));
    const { rows } = parseTenantCsv(simpleCsv);
    expect(await previewTenantImport("org", rows)).toEqual([{ row: 1, status: "error", message: "Olika personer" }]);
    await expect(previewTenantImport("org", rows)).rejects.toThrow("Internt fel");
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
