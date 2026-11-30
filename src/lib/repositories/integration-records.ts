import "server-only";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import type { InvoiceStatus } from "@/lib/database-types";
import { hasSyncWork, syncCommand } from "@/lib/integrations/sync-work";

type Row = Record<string, any>;

function fail(operation: string, error: { code?: string } | null): never {
  throw new Error(`${operation} misslyckades (${error?.code ?? "database_error"}).`);
}

export async function getIntegrationConnectionRecord(
  connectionId: string,
  organizationId?: string
) {
  let query = createAdminClient()
    .from("IntegrationConnection")
    .select("id,organizationId,provider,isActive,credentialsEncrypted,settings,webhookSecret,lastSyncAt")
    .eq("id", connectionId);
  if (organizationId) query = query.eq("organizationId", organizationId);
  const { data, error } = await query.maybeSingle();
  if (error) fail("Integrationsanslutning", error);
  return data as unknown as Row | null;
}

export async function findExternalReferenceRecord(
  organizationId: string,
  externalSystem: string,
  entityType: string,
  externalId: string
) {
  const { data, error } = await createAdminClient()
    .from("ExternalReference")
    .select("id,personId,invoiceId,paymentId,contractId,unitId,syncStatus,lastSyncedAt")
    .eq("organizationId", organizationId)
    .eq("externalSystem", externalSystem)
    .eq("entityType", entityType)
    .eq("externalId", externalId)
    .maybeSingle();
  if (error) fail("Extern referens", error);
  return data as unknown as Row | null;
}

export async function findIntegrationPersonMatches(
  organizationId: string,
  field: "id" | "personalNumber" | "orgNumber" | "email",
  value: string
) {
  const { data, error } = await createAdminClient()
    .from("Person")
    .select("id,protectedIdentity")
    .eq("organizationId", organizationId)
    .eq(field, value)
    .limit(2);
  if (error) fail("Integrationspersonmatchning", error);
  return (data ?? []) as unknown as Row[];
}

export async function queueSyncReviewRecord(input: {
  organizationId: string;
  syncJobId?: string | null;
  entityType: string;
  externalSystem: string;
  externalId: string;
  payload: unknown;
  reason: string;
}) {
  const args = {
    p_organization_id: input.organizationId,
    p_sync_job_id: input.syncJobId ?? null,
    p_entity_type: input.entityType,
    p_external_system: input.externalSystem,
    p_external_id: input.externalId,
    p_payload: input.payload,
    p_reason: input.reason,
  };
  if (hasSyncWork()) return syncCommand<Row>("queue_review", `${input.entityType}:${input.externalId}`, args);
  const { data, error } = await createAdminClient().rpc("queue_sync_review", args);
  if (error) fail("Köa integrationsgranskning", error);
  return data as Row;
}

export async function upsertExternalReferenceRecord(input: {
  organizationId: string;
  externalSystem: string;
  entityType: string;
  externalId: string;
  personId?: string | null;
  contractId?: string | null;
  invoiceId?: string | null;
  syncStatus?: string;
  sourceVersion?: string | null;
  sourceUpdatedAt?: Date | null;
  metadata?: unknown;
}) {
  if (hasSyncWork()) {
    if (input.entityType !== "customer") throw new Error("unsupported_sync_reference_type");
    return syncCommand<Row>("customer_reference", input.externalId, {
      p_organization_id: input.organizationId, p_external_system: input.externalSystem,
      p_external_id: input.externalId, p_person_id: input.personId ?? null,
      p_source_version: input.sourceVersion ?? null, p_source_updated_at: input.sourceUpdatedAt?.toISOString() ?? null,
      p_metadata: input.metadata ?? null,
    });
  }
  const values: Record<string, unknown> = {
    id: randomUUID(),
    organizationId: input.organizationId,
    externalSystem: input.externalSystem,
    entityType: input.entityType,
    externalId: input.externalId,
    syncStatus: input.syncStatus ?? "synced",
    lastSyncedAt: new Date().toISOString(),
    sourceVersion: input.sourceVersion ?? null,
    sourceUpdatedAt: input.sourceUpdatedAt?.toISOString() ?? null,
    metadata: input.metadata ?? null,
  };
  if (input.personId !== undefined) values.personId = input.personId;
  if (input.contractId !== undefined) values.contractId = input.contractId;
  if (input.invoiceId !== undefined) values.invoiceId = input.invoiceId;
  const { data, error } = await createAdminClient()
    .from("ExternalReference")
    .upsert(values, {
      onConflict: "organizationId,externalSystem,entityType,externalId",
      ignoreDuplicates: false,
    })
    .select("id,personId,contractId,invoiceId")
    .single();
  if (error) fail("Spara extern referens", error);
  return data as unknown as Row;
}

export async function getIntegrationInvoice(organizationId: string, invoiceId: string) {
  const { data, error } = await createAdminClient()
    .from("Invoice")
    .select("id,organizationId,personId,contractId,unitId,status,currency,isCreditNote")
    .eq("organizationId", organizationId)
    .eq("id", invoiceId)
    .maybeSingle();
  if (error) fail("Integrationsfaktura", error);
  return data as unknown as Row | null;
}

export async function findContractByReference(
  organizationId: string,
  reference: string
) {
  const admin = createAdminClient();
  // A reference may match either field, including different contracts.
  const [number, invoiceRef] = await Promise.all([
    admin.from("Contract").select("id,unitId").eq("organizationId", organizationId).eq("contractNumber", reference).limit(2),
    admin.from("Contract").select("id,unitId").eq("organizationId", organizationId).eq("invoiceReference", reference).limit(2),
  ]);
  if (number.error) fail("Avtal via avtalsnummer", number.error);
  if (invoiceRef.error) fail("Avtal via fakturareferens", invoiceRef.error);
  const matches = [...new Map([...(number.data ?? []), ...(invoiceRef.data ?? [])].map(row => [row.id, row])).values()];
  return { contract: matches.length === 1 ? matches[0] as unknown as Row : null, ambiguous: matches.length > 1 };
}

export async function getIntegrationContract(organizationId: string, contractId: string) {
  const { data, error } = await createAdminClient()
    .from("Contract")
    .select("id,unitId")
    .eq("organizationId", organizationId)
    .eq("id", contractId)
    .maybeSingle();
  if (error) fail("Integrationsavtal", error);
  return data as unknown as Row | null;
}

export async function findActiveContractsForPerson(
  organizationId: string,
  personId: string
) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("Contract")
    .select("id,unitId,ContractParty!inner(personId,role)")
    .eq("organizationId", organizationId)
    .eq("status", "ACTIVE")
    .eq("ContractParty.personId", personId)
    .in("ContractParty.role", ["TENANT", "CO_TENANT"])
    .order("id")
    .limit(2);
  if (error) fail("Aktiva personavtal", error);
  return (data ?? []) as unknown as Row[];
}

export async function persistExternalInvoiceRecord(input: {
  organizationId: string;
  externalSystem: string;
  entityType: string;
  externalId: string;
  personId: string;
  contractId?: string | null;
  unitId?: string | null;
  creditsInvoiceId?: string | null;
  status: InvoiceStatus;
  invoice: unknown;
  sourceVersion?: string | null;
  sourceUpdatedAt?: Date | null;
}) {
  const args = {
    p_organization_id: input.organizationId,
    p_external_system: input.externalSystem,
    p_entity_type: input.entityType,
    p_external_id: input.externalId,
    p_person_id: input.personId,
    p_contract_id: input.contractId ?? null,
    p_unit_id: input.unitId ?? null,
    p_credits_invoice_id: input.creditsInvoiceId ?? null,
    p_status: input.status,
    p_invoice: input.invoice,
    p_source_version: input.sourceVersion ?? null,
    p_source_updated_at: input.sourceUpdatedAt?.toISOString() ?? null,
  };
  const response = hasSyncWork()
    ? { data: await syncCommand("persist_invoice", input.externalId, args), error: null }
    : await createAdminClient().rpc("persist_external_invoice", args);
  const { data, error } = response;
  if (error) fail("Spara extern faktura", error);
  if (!data || !["created", "updated", "skipped", "review"].includes((data as { status?: string }).status ?? "")) {
    throw new Error("Fakturasynken saknar en verifierbar kvittens.");
  }
  return data as {
    status: "created" | "updated" | "skipped" | "review";
    invoiceId?: string;
    statusConflict?: boolean;
    internalStatus?: string;
    externalStatus?: string;
    reason?: string;
  };
}

export async function startIntegrationSyncJob(input: {
  organizationId: string;
  connectionId: string;
  jobType: string;
}) {
  const { data, error } = await createAdminClient()
    .from("IntegrationSyncJob")
    .insert({
      id: randomUUID(),
      organizationId: input.organizationId,
      connectionId: input.connectionId,
      jobType: input.jobType,
      status: "RUNNING",
      startedAt: new Date().toISOString(),
      correlationId: `sync_${Date.now()}`,
    })
    .select("id,connectionId,jobType,status")
    .single();
  if (error) fail("Starta integrationsjobb", error);
  return data as unknown as Row;
}

export async function finishIntegrationSyncJob(input: {
  organizationId: string;
  jobId: string;
  connectionId: string;
  values: Row;
}) {
  const admin = createAdminClient();
  const finishedAt = new Date().toISOString();
  const { data, error } = await admin
    .from("IntegrationSyncJob")
    .update({ ...input.values, finishedAt })
    .eq("organizationId", input.organizationId)
    .eq("id", input.jobId)
    .eq("connectionId", input.connectionId)
    .eq("managed", false)
    .in("status", ["PENDING", "RUNNING"])
    .select("id,status,itemsProcessed,itemsCreated,itemsUpdated,itemsSkipped,itemsFailed,error")
    .single();
  if (error) fail("Slutför integrationsjobb", error);
  if (data?.status !== "COMPLETED") return data as unknown as Row;
  const { error: connectionError } = await admin
    .from("IntegrationConnection")
    .update({ lastSyncAt: finishedAt })
    .eq("organizationId", input.organizationId)
    .eq("id", input.connectionId)
    .or(`lastSyncAt.is.null,lastSyncAt.lt.${finishedAt}`);
  if (connectionError) fail("Uppdatera integrationens synktid", connectionError);
  return data as unknown as Row;
}

export async function getPendingSyncReview(organizationId: string, itemId: string) {
  const { data, error } = await createAdminClient()
    .from("SyncReviewItem")
    .select("id,entityType,externalSystem,externalId,payload,status")
    .eq("organizationId", organizationId)
    .eq("id", itemId)
    .eq("status", "PENDING")
    .maybeSingle();
  if (error) fail("Integrationsgranskningspost", error);
  return data as unknown as Row | null;
}

export async function resolveSyncReviewRecord(input: {
  organizationId: string;
  itemId: string;
  actorUserId: string;
  status: "RESOLVED" | "REJECTED";
  note?: string;
}) {
  const { data, error } = await createAdminClient()
    .from("SyncReviewItem")
    .update({
      status: input.status,
      resolvedByUserId: input.actorUserId,
      resolvedAt: new Date().toISOString(),
      resolutionNote: input.note ?? null,
    })
    .eq("organizationId", input.organizationId)
    .eq("id", input.itemId)
    .eq("status", "PENDING")
    .select("id,status")
    .single();
  if (error) fail("Lös integrationsgranskningspost", error);
  return data as unknown as Row;
}

/** Verify that an explicit invoice contract actually belongs to the billed party. */
export async function isIntegrationContractParty(organizationId: string, contractId: string, personId: string) {
  const { data, error } = await createAdminClient()
    .from("Contract")
    .select("id,ContractParty!inner(personId,role)")
    .eq("organizationId", organizationId).eq("id", contractId)
    .eq("ContractParty.personId", personId).in("ContractParty.role", ["TENANT", "CO_TENANT"])
    .maybeSingle();
  if (error) fail("Verifiera fakturans avtalspart", error);
  return Boolean(data);
}
