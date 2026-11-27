import { parse, CsvError } from "csv-parse/sync";
import { audit } from "@/lib/audit";
import { generateToken, hmacSha256, safeEqual, sha256 } from "@/lib/crypto";
import type { Person } from "@/lib/database-types";
import { sendInvitationEmail } from "@/lib/email";
import { getAppUrl } from "@/lib/app-url";
import { getSupabaseSecretKey } from "@/lib/supabase/env";
import { registerExistingTenantCommand } from "@/lib/repositories/tenant-operations";
import {
  createImportJobRecord,
  createInvitationRecord,
  findTenantPerson,
  finishImportJobRecord,
  getImportUnitState,
  TenantIdentityConflictError,
} from "@/lib/repositories/tenant-import-records";

/**
 * Hantering av befintliga hyresgäster som registreras i efterhand.
 * En person är EN person – vid registrering matchas alltid mot befintliga
 * personer (e-post, personnummer) innan en ny skapas.
 */

export interface ExistingTenantInput {
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  personalNumber?: string;
  address?: string;
  postalCode?: string;
  city?: string;
  unitId: string;
  contractNumber?: string;
  contractStartDate: Date;
  contractEndDate?: Date;
  rent: number;
  deposit?: number;
  noticePeriodMonths?: number;
  invoiceReference?: string;
  externalSystem?: string;
  externalCustomerId?: string;
  externalContractId?: string;
}

export interface PersonMatch {
  person: Person;
  matchedBy: "email" | "personalNumber";
}

/** Dubblettkontroll: hitta befintlig person via e-post eller personnummer. */
export async function findExistingPerson(
  organizationId: string,
  input: { email?: string | null; personalNumber?: string | null }
): Promise<PersonMatch | null> {
  return (await findTenantPerson(organizationId, input)) as PersonMatch | null;
}

/**
 * Registrera befintlig hyresgäst med redan aktivt avtal (efterhandsregistrering).
 * Skapar/matchar person, skapar aktivt avtal, markerar objektet som uthyrt och
 * mappar externa referenser. Allt i en transaktion.
 */
export async function registerExistingTenant(
  organizationId: string,
  input: ExistingTenantInput,
  actorUserId?: string
) {
  return registerExistingTenantCommand({
    organizationId,
    ...input,
    actorUserId,
  });
}

/** Skapa inbjudan till Mina sidor för en person (befintlig hyresgäst). */
export async function createInvitation(
  organizationId: string,
  personId: string,
  actorUserId?: string
) {
  const token = generateToken(32);
  const invitation = await createInvitationRecord({
    organizationId,
    personId,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24 * 14),
    actorUserId,
  });
  const url = `${getAppUrl()}/aktivera/${token}`;
  await sendInvitationEmail(invitation.email, url);
  return { invitation, activationUrl: url };
}

export interface TenantImportRow {
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  personalNumber?: string;
  unitNumber: string;
  contractNumber?: string;
  contractStartDate: string;
  rent: string;
  externalCustomerId?: string;
  externalSystem?: string;
}

export interface ImportRowResult {
  row: number;
  status: "created" | "skipped" | "error";
  message: string;
  contractId?: string;
  personId?: string;
}

const previewValidityMs = 30 * 60 * 1000;

function previewSignature(organizationId: string, actorUserId: string, csv: string, signedAt: number) {
  return hmacSha256(getSupabaseSecretKey(), JSON.stringify([
    "tenant-import-preview", organizationId, actorUserId, sha256(csv), signedAt,
  ]));
}

export function signTenantImportPreview(organizationId: string, actorUserId: string, csv: string) {
  const signedAt = Date.now();
  return `${signedAt}.${previewSignature(organizationId, actorUserId, csv, signedAt)}`;
}

export function verifyTenantImportPreview(
  proof: string,
  organizationId: string,
  actorUserId: string,
  csv: string,
): boolean {
  const [timestamp, signature, extra] = proof.split(".");
  if (!/^\d{13}$/.test(timestamp) || !/^[0-9a-f]{64}$/.test(signature ?? "") || extra !== undefined) return false;
  const signedAt = Number(timestamp);
  const age = Date.now() - signedAt;
  return age >= 0 && age <= previewValidityMs &&
    safeEqual(signature, previewSignature(organizationId, actorUserId, csv, signedAt));
}

/** Tolka CSV-innehåll (kommaseparerat eller semikolon) med rubrikrad. */
export function parseTenantCsv(content: string): { rows: TenantImportRow[]; errors: string[] } {
  const required = ["firstName", "lastName", "unitNumber", "contractStartDate", "rent"];
  const options = { bom: true, skip_empty_lines: true, trim: true };
  const candidates: { delimiter: string; headers: string[]; missing: string[] }[] = [];
  for (const delimiter of [",", ";"]) {
    try {
      const [header = []] = parse(content, { ...options, delimiter, to: 1 });
      const headers = header.map((value) => value.trim());
      const missing = required.filter((field) => !headers.includes(field));
      candidates.push({ delimiter, headers, missing });
    } catch (error) {
      if (!(error instanceof CsvError)) throw error;
    }
  }

  const header = candidates.sort((left, right) => left.missing.length - right.missing.length)[0];
  if (!header) return { rows: [], errors: ["CSV-rubriken kunde inte läsas. Kontrollera avgränsare och citattecken."] };
  if (header.headers.length === 0) return { rows: [], errors: ["Filen saknar datarader."] };
  if (header.missing.length) {
    return { rows: [], errors: header.missing.map((field) => `Kolumn saknas: ${field}`) };
  }
  if (header.headers.some((field) => !field) || new Set(header.headers).size !== header.headers.length) {
    return { rows: [], errors: ["CSV-rubriken innehåller tomma eller dubbla kolumnnamn."] };
  }

  try {
    const [, ...records] = parse(content, { ...options, delimiter: header.delimiter });
    if (records.length === 0) return { rows: [], errors: ["Filen saknar datarader."] };
    const rows = records.map((values) => Object.fromEntries(
      header.headers.map((field, index) => [field, values[index].trim()]),
    ) as unknown as TenantImportRow);
    return { rows, errors: [] };
  } catch (error) {
    if (!(error instanceof CsvError)) throw error;
    const location = error.lines ? ` på rad ${error.lines}` : "";
    const message = error.code === "CSV_RECORD_INCONSISTENT_FIELDS_LENGTH"
      ? "Antalet kolumner skiljer sig från rubrikraden"
      : "Kontrollera avgränsare och citattecken";
    return { rows: [], errors: [`Ogiltig CSV${location}. ${message}.`] };
  }
}

export function parseTenantRent(value: string): number | undefined {
  const trimmed = value.trim();
  if (!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[,.]\d{1,2})?$/.test(trimmed)) return undefined;
  const amount = Number(trimmed.replace(/[ \u00a0\u202f]/g, "").replace(",", "."));
  return amount > 0 && amount <= 9_999_999_999.99 ? amount : undefined;
}

function validateImportRow(row: TenantImportRow) {
  if (!row.firstName || !row.lastName) return { status: "error", message: "Namn saknas." } as const;
  const rent = parseTenantRent(row.rent);
  if (rent === undefined) return { status: "error", message: "Ogiltig hyra. Använd exempelvis 8 500,50." } as const;
  const startDate = new Date(row.contractStartDate);
  if (Number.isNaN(startDate.getTime())) return { status: "error", message: "Ogiltigt startdatum." } as const;
  return { status: "valid", rent, startDate } as const;
}

/** Validera importrader utan att skriva något (förhandsgranskning). */
export async function previewTenantImport(
  organizationId: string,
  rows: TenantImportRow[]
): Promise<ImportRowResult[]> {
  const results: ImportRowResult[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowNo = i + 1;
    const validation = validateImportRow(row);
    if (validation.status === "error") {
      results.push({ row: rowNo, ...validation });
      continue;
    }
    const { unit, hasActiveContract } = await getImportUnitState(organizationId, row.unitNumber);
    if (!unit) {
      results.push({ row: rowNo, status: "error", message: `Objekt ${row.unitNumber} finns inte.` });
      continue;
    }
    if (hasActiveContract) {
      results.push({ row: rowNo, status: "skipped", message: `Objekt ${row.unitNumber} har redan aktivt avtal.` });
      continue;
    }
    let match: PersonMatch | null;
    try {
      match = await findExistingPerson(organizationId, row);
    } catch (error) {
      if (!(error instanceof TenantIdentityConflictError)) throw error;
      results.push({ row: rowNo, status: "error", message: error.message });
      continue;
    }
    results.push({
      row: rowNo,
      status: "created",
      message: match
        ? `OK – matchar befintlig person ${match.person.firstName} ${match.person.lastName} (${match.matchedBy}).`
        : "OK – ny person skapas.",
    });
  }
  return results;
}

/** Kör importen på riktigt. Varje rad i egen transaktion så att en felrad inte fäller övriga. */
export async function runTenantImport(
  organizationId: string,
  rows: TenantImportRow[],
  actorUserId?: string,
  fileName?: string
) {
  const job = await createImportJobRecord({
    organizationId,
    totalRows: rows.length,
    actorUserId,
    fileName,
  });

  const results: ImportRowResult[] = [];
  let success = 0, errors = 0, skipped = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowNo = i + 1;
    try {
      const validation = validateImportRow(row);
      if (validation.status === "error") {
        results.push({ row: rowNo, ...validation });
        errors++;
        continue;
      }
      const { unit, hasActiveContract } = await getImportUnitState(organizationId, row.unitNumber);
      if (!unit) {
        results.push({ row: rowNo, status: "error", message: `Objekt ${row.unitNumber} finns inte.` });
        errors++;
        continue;
      }
      if (hasActiveContract) {
        results.push({ row: rowNo, status: "skipped", message: "Objektet har redan aktivt avtal." });
        skipped++;
        continue;
      }
      const { person, contract } = await registerExistingTenant(
        organizationId,
        {
          firstName: row.firstName,
          lastName: row.lastName,
          email: row.email || undefined,
          phone: row.phone || undefined,
          personalNumber: row.personalNumber || undefined,
          unitId: unit.id,
          contractNumber: row.contractNumber || undefined,
          contractStartDate: validation.startDate,
          rent: validation.rent,
          externalSystem: row.externalSystem || undefined,
          externalCustomerId: row.externalCustomerId || undefined,
        },
        actorUserId
      );
      results.push({
        row: rowNo,
        status: "created",
        message: `Avtal ${contract.contractNumber} skapat.`,
        contractId: contract.id,
        personId: person.id,
      });
      success++;
    } catch (e) {
      results.push({ row: rowNo, status: "error", message: e instanceof Error ? e.message : "Okänt fel." });
      errors++;
    }
  }

  const updated = await finishImportJobRecord(organizationId, job.id, {
    status: errors > 0 ? "COMPLETED_WITH_ERRORS" : "COMPLETED",
    successRows: success,
    errorRows: errors,
    skippedRows: skipped,
    rowResults: results,
  });

  await audit({
    organizationId,
    userId: actorUserId,
    action: "tenant_import",
    entityType: "import_job",
    entityId: job.id,
    after: { total: rows.length, success, errors, skipped },
  });

  return { job: updated, results };
}
