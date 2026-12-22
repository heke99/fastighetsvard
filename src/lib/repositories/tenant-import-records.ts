import "server-only";
import { assertContractImportRunning } from "@/lib/import-switches";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ImportRowResult, TenantImportProgress } from "@/lib/tenant-import-progress";

type Row = Record<string, any>;

function fail(operation: string, error: { code?: string; message?: string } | null): never {
  throw new Error(`${operation} misslyckades (${error?.code ?? "database_error"}).`);
}

export class TenantIdentityConflictError extends Error {
  constructor() {
    super("E-postadressen och personnumret stämmer inte överens. Kontrollera personuppgifterna innan import.");
    this.name = "TenantIdentityConflictError";
  }
}

export async function findTenantPerson(
  organizationId: string,
  input: { email?: string | null; personalNumber?: string | null }
) {
  if (!input.email && !input.personalNumber) return null;
  const { data, error } = await createAdminClient().rpc("resolve_tenant_import_identity", {
    p_organization_id: organizationId,
    p_email: input.email ?? null,
    p_personal_number: input.personalNumber ?? null,
  });
  if (error?.message.includes("tenant_identity_conflict")) throw new TenantIdentityConflictError();
  if (error) fail("Personmatchning för import", error);
  if (!data) return null;
  const { matchedBy, ...person } = data as {
    matchedBy: "email" | "personalNumber";
    id: string;
    firstName: string;
    lastName: string;
  };
  return { person, matchedBy };
}

export async function getImportUnitState(organizationId: string, unitNumber: string, propertyId?: string) {
  const admin = createAdminClient();
  let query = admin.from("Unit").select("id,unitNumber,propertyId")
    .eq("organizationId", organizationId).eq("unitNumber", unitNumber);
  if (propertyId?.trim()) query = query.eq("propertyId", propertyId.trim());
  const { data: units, error: unitError } = await query.limit(2);
  if (unitError) fail("Importobjekt", unitError);
  if (units && units.length > 1) throw new Error("Objektsnumret finns på flera fastigheter. Ange fastighets-ID.");
  const unit = units?.[0];
  if (!unit) return { unit: null, hasActiveContract: false };
  const { data: contract, error: contractError } = await admin
    .from("Contract")
    .select("id")
    .eq("organizationId", organizationId)
    .eq("unitId", unit.id)
    .in("status", ["ACTIVE", "SIGNED"])
    .limit(1)
    .maybeSingle();
  if (contractError) fail("Importobjektets avtal", contractError);
  return { unit: unit as unknown as Row, hasActiveContract: Boolean(contract) };
}

export async function prepareInvitationDelivery(input: {
  organizationId: string; personId: string; actorUserId?: string; operationId: string; appOrigin: string;
}) {
  const { data, error } = await createAdminClient().rpc("prepare_person_invitation_delivery", {
    p_organization_id: input.organizationId, p_person_id: input.personId, p_actor_user_id: input.actorUserId ?? null,
    p_operation_id: input.operationId, p_app_origin: input.appOrigin,
  });
  if (error || typeof data?.id !== "string" || typeof data.email !== "string" ||
      typeof data.appOrigin !== "string" || typeof data.confirmed !== "boolean") {
    throw new Error("Inbjudans utskick kunde inte förberedas.");
  }
  return data as { id: string; email: string; appOrigin: string; confirmed: boolean; invitation?: { acceptedAt?: string; revokedAt?: string; lockedAt?: string; expiresAt?: string } };
}

export async function confirmInvitationDelivery(input: {
  organizationId: string; personId: string; deliveryId: string; tokenHash: string;
}) {
  const { data, error } = await createAdminClient().rpc("confirm_person_invitation_delivery", {
    p_organization_id: input.organizationId, p_person_id: input.personId,
    p_delivery_id: input.deliveryId, p_token_hash: input.tokenHash,
  });
  if (error || data?.confirmed !== true) throw new Error("Inbjudans utskick kunde inte bekräftas.");
}

export async function createInvitationRecord(input: {
  organizationId: string;
  personId: string;
  tokenHash: string;
  expiresAt: Date;
  actorUserId?: string;
}) {
  const { data, error } = await createAdminClient().rpc("create_person_invitation", {
    p_organization_id: input.organizationId,
    p_person_id: input.personId,
    p_token_hash: input.tokenHash,
    p_expires_at: input.expiresAt.toISOString(),
    p_actor_user_id: input.actorUserId ?? null,
  });
  if (error) {
    const message =
      error.message.includes("person_not_found") ? "Personen hittades inte."
      : error.message.includes("person_email_missing") ? "Personen saknar e-postadress."
      : error.message.includes("person_already_has_account") ? "Personen har redan ett konto."
      : null;
    if (message) throw new Error(message);
    fail("Skapa inbjudan", error);
  }
  const receipt = data as { id: string; email: string; personId: string; expiresAt: string } | null;
  if (!receipt || typeof receipt.id !== "string" || !receipt.id || receipt.personId !== input.personId ||
      typeof receipt.email !== "string" || !receipt.email.trim() || typeof receipt.expiresAt !== "string" || !receipt.expiresAt) {
    throw new Error("Inbjudan kunde inte bekräftas. Kontrollera personens inbjudningar innan du försöker igen.");
  }
  return receipt;
}

export async function previewImportRowsRecord(organizationId: string, actorUserId: string, rows: unknown[]) {
  const { data, error } = await createAdminClient().rpc("preview_tenant_import_rows", {
    p_organization_id: organizationId, p_actor_user_id: actorUserId, p_rows: rows,
  });
  if (error) fail("Förhandsgranska import", error);
  return data as ImportRowResult[];
}

export async function tenantImportJobCommand(input: {
  organizationId: string;
  actorUserId: string;
  command: "prepare" | "batch" | "read" | "cancel" | "pause" | "resume" | "stop" | "delete_source";
  pausedAt?: string;
  jobId?: string;
  rows?: unknown[];
  decisions?: string[];
  expectedOffset?: number;
  mappedSourceHash?: string;
}): Promise<TenantImportProgress> {
  if (input.command === "prepare" || input.command === "batch" || input.command === "resume") assertContractImportRunning();
  const admin = createAdminClient();
  const params = {
    p_organization_id: input.organizationId,
    p_actor_user_id: input.actorUserId,
    p_command: input.command,
    p_job_id: input.jobId ?? null,
    p_rows: input.command === "resume" ? {pausedAt:input.pausedAt} : input.decisions ? { rows: input.rows, decisions: input.decisions } : input.rows ?? null,
    p_expected_offset: input.expectedOffset ?? 0,
    ...(input.mappedSourceHash ? { p_mapped_source_hash: input.mappedSourceHash } : {}),
  };
  let result = await admin.rpc("tenant_import_job_command", params);
  // The read command only persists expiry under the job lock. Once expired,
  // replay reads the same cleared source and does not create another audit.
  if (input.command === "read" && result.error &&
      ([0, 502, 503, 504].includes(result.status) || result.error.code === "57014")) {
    result = await admin.rpc("tenant_import_job_command", params);
  }
  const { data, error } = result;
  if (error) {
    if (error.message?.includes("import_job_not_found")) throw new Error("Importjobbet hittades inte.");
    if (error.message?.includes("import_permission_denied")) throw new Error("Du saknar behörighet till importen.");
    if (error.message?.includes("import_offset_changed")) throw new Error("Importen har ändrats. Hämta det sparade resultatet och fortsätt därifrån.");
    if (input.command === "read") {
      console.error("FaddeBo saved tenant import read failed", { status: result.status, code: error.code });
    }
    fail("Behandla importjobb", error);
  }
  return validateTenantImportReceipt(data, input.jobId);
}

export class ImportSourceChangedError extends Error {}

export async function reviewTenantImportSourceRecord(input: {
  organizationId: string;
  actorUserId: string;
  jobId: string;
  rows: unknown[];
  mappedSourceHash: string;
  rowNumber?: number;
  attempt?: string;
  decision?: string;
}): Promise<TenantImportProgress> {
  if (input.rowNumber !== undefined) assertContractImportRunning();
  const { data, error } = await createAdminClient().rpc("review_tenant_import_source", {
    p_organization_id: input.organizationId,
    p_actor_user_id: input.actorUserId,
    p_job_id: input.jobId,
    p_rows: input.decision ? {rows: input.rows, decision: input.decision} : input.rows,
    p_mapped_source_hash: input.mappedSourceHash,
    p_row_number: input.rowNumber ?? null,
    p_attempt: input.attempt ?? null,
  });
  if (error?.message.includes("import_source_changed")) throw new ImportSourceChangedError("Filen eller kolumnkopplingen stämmer inte med det sparade importjobbet.");
  if (error?.message.includes("import_group_requires_review")) throw new Error("Granska hela avtalsgruppen i en ny rättningsfil.");
  if (error?.message.includes("import_row_not_reconsiderable")) throw new Error("Raden kan inte omprövas. Läs in det sparade resultatet igen.");
  if (error) fail("Kontrollera importunderlag", error);
  return validateTenantImportReceipt(data, input.jobId);
}

function validateTenantImportReceipt(data: unknown, jobId?: string): TenantImportProgress {
  const receipt = data as TenantImportProgress | null;
  const validCount = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0;
  if (!receipt || typeof receipt.id !== "string" || !receipt.id.trim() ||
      (jobId != null && receipt.id !== jobId) ||
      !["RUNNING", "COMPLETED", "COMPLETED_WITH_ERRORS", "FAILED"].includes(receipt.status) ||
      ![receipt.totalRows, receipt.processedRows, receipt.successRows, receipt.errorRows, receipt.skippedRows].every(validCount) ||
      receipt.processedRows > receipt.totalRows ||
      receipt.successRows + receipt.errorRows + receipt.skippedRows !== receipt.processedRows ||
      receipt.complete !== (receipt.status !== "RUNNING") ||
      (["COMPLETED", "COMPLETED_WITH_ERRORS"].includes(receipt.status) && receipt.processedRows !== receipt.totalRows) ||
      (receipt.status === "COMPLETED" && receipt.errorRows !== 0) ||
      (receipt.status === "COMPLETED_WITH_ERRORS" && receipt.errorRows === 0) ||
      !Array.isArray(receipt.rowResults) || receipt.rowResults.length !== receipt.processedRows) {
    throw new Error("Importens sparade resultat kunde inte bekräftas. Läs in importjobbet igen innan du fortsätter.");
  }
  const counts = { created: 0, error: 0, skipped: 0 };
  for (const [index, row] of receipt.rowResults.entries()) {
    if (!row || row.row !== index + 1 || typeof row.message !== "string" ||
        !["created", "error", "skipped"].includes(row.status)) {
      throw new Error("Importens sparade rader kunde inte bekräftas.");
    }
    counts[row.status]++;
  }
  if (counts.created !== receipt.successRows || counts.error !== receipt.errorRows || counts.skipped !== receipt.skippedRows) {
    throw new Error("Importens sparade rader kunde inte bekräftas.");
  }
  return receipt;
}

export async function purgeExpiredTenantImportSources(): Promise<number> {
  const { data, error } = await createAdminClient().rpc("purge_expired_tenant_import_sources", { p_limit: 100 });
  if (error) fail("Rensa utgångna importunderlag", error);
  if (!Number.isSafeInteger(data) || data < 0) throw new Error("Rensningen av importunderlag kunde inte bekräftas.");
  return data as number;
}
