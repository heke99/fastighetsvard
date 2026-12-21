import { randomUUID } from "node:crypto";
import { z } from "zod";
import { parse, CsvError } from "csv-parse/sync";
import { hmacSha256, safeEqual, sha256 } from "@/lib/crypto";
import type { Person } from "@/lib/database-types";
import { sendInvitationEmail } from "@/lib/email";
import { getAppUrl } from "@/lib/app-url";
import { getSupabaseSecretKey } from "@/lib/supabase/env";
import { registerExistingTenantCommand } from "@/lib/repositories/tenant-operations";
import {
  prepareInvitationDelivery,
  confirmInvitationDelivery,
  findTenantPerson,
  previewImportRowsRecord,
  tenantImportJobCommand,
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
  actorUserId?: string,
  operationId: string = randomUUID(),
  expectedEmail?: string,
) {
  const delivery = await prepareInvitationDelivery({ organizationId, personId, actorUserId, operationId, appOrigin: getAppUrl() });
  if (expectedEmail && expectedEmail.trim().toLowerCase() !== delivery.email.trim().toLowerCase()) {
    throw new Error("Adressen har ändrats. Kontrollera personkortet före utskick.");
  }
  if (delivery.confirmed) return;
  const token = hmacSha256(getSupabaseSecretKey(), JSON.stringify(["tenant-invitation-delivery", delivery.id]));
  const url = `${delivery.appOrigin}/aktivera/${token}`;
  await sendInvitationEmail(delivery.email, url, `tenant-invitation/${delivery.id}`);
  await confirmInvitationDelivery({ organizationId, personId, deliveryId: delivery.id, tokenHash: sha256(token) });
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

export type { ImportRowResult } from "@/lib/tenant-import-progress";
import type { ImportRowResult } from "@/lib/tenant-import-progress";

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
  if (Buffer.byteLength(content, "utf8") > 750_000) return { rows: [], errors: ["Filen är för stor. Dela upp den i filer mindre än 750 kB."] };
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
    if (records.length > 2000) return { rows: [], errors: ["Importera högst 2 000 datarader åt gången."] };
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
  if (row.externalCustomerId?.trim() && !row.externalSystem?.trim()) {
    return { status: "error", message: "Ange externt system för kund-ID." } as const;
  }
  if (row.email?.trim() && !z.email().safeParse(row.email.trim()).success) {
    return { status: "error", message: "Ogiltig e-postadress." } as const;
  }
  if (!row.firstName || !row.lastName) return { status: "error", message: "Namn saknas." } as const;
  const rent = parseTenantRent(row.rent);
  if (rent === undefined) return { status: "error", message: "Ogiltig hyra. Använd exempelvis 8 500,50." } as const;
  const startDate = new Date(row.contractStartDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(row.contractStartDate) || Number.isNaN(startDate.getTime()) || startDate.toISOString().slice(0, 10) !== row.contractStartDate) return { status: "error", message: "Ogiltigt startdatum." } as const;
  return { status: "valid", rent, startDate } as const;
}

/** Fixed field order and normalized values make identical source retries stable. */
export function prepareTenantImportRows(rows: TenantImportRow[]) {
  if (rows.length < 1 || rows.length > 2000) throw new Error("Importera mellan 1 och 2 000 datarader åt gången.");
  return rows.map(row => {
    const validation = validateImportRow(row);
    return {
      firstName: row.firstName.trim(), lastName: row.lastName.trim(),
      email: row.email?.trim().toLowerCase() ?? "", phone: row.phone?.trim() ?? "",
      personalNumber: row.personalNumber?.trim() ?? "", unitNumber: row.unitNumber.trim(),
      contractNumber: row.contractNumber?.trim() ?? "", contractStartDate: row.contractStartDate,
      rent: validation.status === "valid" ? validation.rent : null,
      externalCustomerId: row.externalCustomerId?.trim() ?? "", externalSystem: row.externalSystem?.trim() ?? "",
      inputError: validation.status === "error" ? validation.message : null,
    };
  });
}

/** One scoped database request previews the complete bounded source. */
export async function previewTenantImport(
  organizationId: string, rows: TenantImportRow[], actorUserId: string,
): Promise<ImportRowResult[]> {
  return previewImportRowsRecord(organizationId, actorUserId, prepareTenantImportRows(rows));
}

/** Persist the source once and execute at most one fifty-row transaction. */
export async function runTenantImport(
  organizationId: string, rows: TenantImportRow[], actorUserId: string, _fileName?: string, mappedCsv?: string,
) {
  const prepared = await tenantImportJobCommand({
    organizationId, actorUserId, command: "prepare", rows: prepareTenantImportRows(rows),
    mappedSourceHash: mappedCsv === undefined ? undefined : sha256(mappedCsv),
  });
  // Do not silently advance after a lost initial response: the existing durable
  // offset is returned first, and the next confirmed request continues from it.
  const job = prepared.processedRows > 0 || prepared.complete ? prepared : await tenantImportJobCommand({
    organizationId, actorUserId, command: "batch", jobId: prepared.id, expectedOffset: 0,
  });
  return { job, results: job.rowResults };
}

export async function continueTenantImport(
  organizationId: string, actorUserId: string, jobId: string, expectedOffset: number,
) {
  if (!jobId || !Number.isSafeInteger(expectedOffset) || expectedOffset < 0) throw new Error("Ogiltig importfortsättning.");
  const job = await tenantImportJobCommand({ organizationId, actorUserId, command: "batch", jobId, expectedOffset });
  return { job, results: job.rowResults };
}
