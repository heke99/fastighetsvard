import "server-only";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  findContractByReference,
  findExternalReferenceRecord,
  queueSyncReviewRecord,
  bindExternalContractReference,
  refreshMappedCustomerReference,
} from "@/lib/repositories/integration-records";

type Row = Record<string, any>;

function fail(operation: string, error: { code?: string } | null): never {
  throw new Error(`${operation} misslyckades (${error?.code ?? "database_error"}).`);
}

export async function findInboundWebhookConnection(
  provider: string,
  organizationId?: string
) {
  let query = createAdminClient()
    .from("IntegrationConnection")
    .select("id,organizationId,provider,webhookSecret")
    .eq("provider", provider)
    .eq("isActive", true);
  if (organizationId) query = query.eq("organizationId", organizationId);
  const { data, error } = await query.limit(2);
  if (error) fail("Inkommande webhook-anslutning", error);
  if ((data ?? []).length !== 1) return null;
  return data![0] as unknown as Row;
}

export async function createInboundWebhookEvent(input: {
  organizationId: string;
  provider: string;
  eventId: string;
  eventType: string;
  payload: unknown;
}) {
  const admin = createAdminClient();
  const { data, error } = await admin.from("InboundWebhookEvent")
    .upsert({
      id: randomUUID(),
      organizationId: input.organizationId,
      provider: input.provider,
      eventId: input.eventId,
      eventType: input.eventType,
      payload: input.payload,
      signatureValid: true,
    }, { onConflict: "organizationId,provider,eventId", ignoreDuplicates: true })
    .select("id,processingState")
    .maybeSingle();
  if (error) fail("Registrera inkommande webhook", error);
  if (data) return { ...data, duplicate: false, conflict: false };

  const { data: existing, error: readError } = await admin.from("InboundWebhookEvent")
    .select("id,processingState,eventType,payload")
    .eq("organizationId", input.organizationId)
    .eq("provider", input.provider)
    .eq("eventId", input.eventId)
    .single();
  if (readError) fail("Läs mottagen webhook", readError);
  return { id:existing.id,processingState:existing.processingState, duplicate:true, conflict: existing.eventType!==input.eventType || !isDeepStrictEqual(existing.payload,input.payload) };
}

export interface InboundAccountingJob {
  id: string;
  organizationId: string;
  provider: string;
  payload: { type: string; data?: Record<string, unknown> };
  leaseId: string;
}

export async function claimInboundAccountingWebhooks(eventId: string | null, limit: number) {
  const { data, error } = await createAdminClient().rpc("claim_inbound_accounting_webhooks", {
    p_event_row_id: eventId,
    p_limit: limit,
  });
  if (error) fail("Hämta inkommande webhooks", error);
  if (!Array.isArray(data) || data.some(job => !job || typeof job.id !== "string" || !job.id ||
    typeof job.organizationId !== "string" || !job.organizationId || typeof job.provider !== "string" || !job.provider ||
    typeof job.leaseId !== "string" || !job.leaseId)) {
    throw new Error("Inkommande webhookkö saknar verifierbar reservation.");
  }
  return data as InboundAccountingJob[];
}

export async function finishInboundWebhookEvent(
  job: InboundAccountingJob,
  processingError: string | null,
  permanent = false,
) {
  const { data, error } = await createAdminClient().rpc("finish_inbound_accounting_webhook", {
    p_event_row_id: job.id,
    p_lease_id: job.leaseId,
    p_error: processingError,
    p_permanent: permanent,
  });
  if (error) fail("Slutför inkommande webhook", error);
  return data === true;
}

export async function applyInboundCustomerEvent(input: {
  organizationId: string;
  provider: string;
  externalId: string;
  data: { phone?: string; address?: string };
}) {
  const reference = await findExternalReferenceRecord(
    input.organizationId,
    input.provider,
    "customer",
    input.externalId
  );
  async function requireReview(reason: string, payload: unknown = input.data) {
    await queueSyncReviewRecord({
      organizationId: input.organizationId,
      entityType: "customer",
      externalSystem: input.provider,
      externalId: input.externalId,
      payload,
      reason,
    });
    return "review" as const;
  }
  if (!reference?.personId) return requireReview("Webhook för okänd kund – kräver manuell matchning.");
  const updates = Object.fromEntries(
    Object.entries({
      phone: input.data.phone,
      address: input.data.address,
    }).filter(([, value]) => value !== undefined)
  );
  const people = createAdminClient().from("Person");
  const target = Object.keys(updates).length ? people.update(updates).select("id") : people.select("id");
  const { data, error } = await target
    .eq("organizationId", input.organizationId)
    .eq("id", reference.personId)
    .eq("protectedIdentity", false)
    .maybeSingle();
  if (error) fail("Uppdatera webhook-kund", error);
  if (!data) return requireReview("Den kopplade kunden är inte tillgänglig för synk.", {});
  if (!await refreshMappedCustomerReference({
    organizationId: input.organizationId, externalSystem: input.provider,
    externalId: input.externalId, personId: reference.personId,
  })) return requireReview("Kundreferensen ändrades under behandlingen.", {});
  return "updated" as const;
}

export async function applyInboundContractReference(input: {
  organizationId: string;
  provider: string;
  externalContractId: string;
  contractNumber: string;
}) {
  const { contract, ambiguous } = await findContractByReference(input.organizationId, input.contractNumber);
  if (!contract || ambiguous) {
    await queueSyncReviewRecord({
      organizationId: input.organizationId, entityType: "contract",
      externalSystem: input.provider, externalId: input.externalContractId,
      payload: { externalContractId: input.externalContractId, contractNumber: input.contractNumber },
      reason: ambiguous ? "Avtalsreferensen matchar flera avtal." : "Avtalsreferensen matchar inget avtal.",
    });
    return false;
  }
  const mapped = await bindExternalContractReference({
    organizationId: input.organizationId, externalSystem: input.provider,
    externalId: input.externalContractId, contractId: contract.id,
  });
  if (!mapped) {
    await queueSyncReviewRecord({
      organizationId: input.organizationId, entityType: "contract",
      externalSystem: input.provider, externalId: input.externalContractId,
      payload: { externalContractId: input.externalContractId, contractNumber: input.contractNumber },
      reason: "Det externa avtals-ID:t är redan bundet till ett annat avtal. Ingen koppling har ändrats.",
    });
  }
  return mapped;
}
