import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { utcTimestampForClient } from "@/lib/utc-timestamp";
import { SigningCodeRateLimitError, SigningCodeRestartRequired } from "@/lib/signing-code-availability";

const DOMAIN_ERROR_MESSAGES: Record<string, string> = {
  person_mismatch: "Åtgärden tillhör inte den inloggade personen.",
  organization_mismatch: "Åtgärden tillhör en annan organisation.",
  permission_denied: "Du saknar behörighet för åtgärden.",
  listing_not_found: "Annonsen hittades inte.",
  listing_not_publishable: "Annonsen behöver ett giltigt objekt, en rubrik och en beskrivning före publicering.",
  listing_brand_inactive: "Annonsens varumärke är inaktivt.",
  listing_category_not_public: "Annonskategorin eller objekttypen ingår inte i den publika katalogen.",
  listing_category_mismatch: "Annonsens kategori stämmer inte med objekttypen.",
  listing_deadline_before_publication: "Sista ansökningsdagen måste vara efter den planerade publiceringstiden.",
  listing_unit_unavailable: "Objektets status tillåter inte publik visning.",
  listing_price_required: "Ange ett positivt försäljningspris på annonsen eller objektet före publicering.",
  listing_rent_required: "Ange en positiv månadshyra på annonsen eller objektet före publicering.",
  listing_not_open: "Annonsen är inte öppen för ansökningar.",
  application_deadline_passed: "Sista ansökningsdatum har passerat.",
  application_payload_invalid: "Kontrollera uppgifterna i ansökan och försök igen.",
  withdrawal_viewings_changed: "Visningarna eller dina platser har ändrats. Ladda om ansökan och granska dem igen.",
  application_has_active_offer: "Besvara det utestående erbjudandet innan du återkallar ansökan. Kontakta FaddeBo om svarstiden har passerat.",
  application_cannot_be_withdrawn: "Ansökan kan inte återkallas i sitt nuvarande läge.",
  active_application_exists: "Du har redan en ansökan för det här objektet.",
  application_reopen_conflict: "Ansökan kan inte öppnas igen eftersom den sökande redan har en pågående ansökan för objektet.",
  co_applicants_not_supported: "Medsökande kan ännu inte läggas till digitalt.",
  application_not_found: "Ansökan hittades inte.",
  application_not_offerable: "Ansökan är inte i ett läge där erbjudande kan skickas.",
  optimistic_lock_conflict: "Uppgifterna har ändrats av någon annan. Ladda om sidan och försök igen.",
  listing_media_review_changed: "Annonsens bilder har ändrats. Öppna förhandsvisningen och granska bilderna igen.",
  offer_not_found: "Erbjudandet hittades inte.",
  offer_person_mismatch: "Erbjudandet tillhör inte dig.",
  offer_already_open: "Det finns redan ett öppet erbjudande för ansökan.",
  offer_terms_unavailable: "Erbjudandet saknar sparade villkor. Kontakta uthyraren för ett nytt erbjudande.",
  offer_start_date_conflict: "Tillträdesdatumet har ändrats. Kontakta uthyraren för ett nytt erbjudande.",
  offer_not_open: "Erbjudandet är redan besvarat eller återkallat.",
  offer_expired: "Svarstiden för erbjudandet har gått ut.",
  unit_already_reserved: "Bostaden har redan reserverats.",
  unit_has_binding_contract: "Bostaden har redan ett bindande avtalsärende.",
  maintenance_no_current_tenancy: "Felanmälan kräver ett pågående avtal för platsen.",
  invalid_contract_period: "Ange en giltig avtalsperiod.",
  unit_type_not_rentable: "Det går inte att skapa ett hyresavtal för den här typen av objekt.",
  unit_not_available: "Bostaden är inte längre tillgänglig.",
  idempotency_key_reused_with_different_request: "Samma begäran har återanvänts med ändrade uppgifter.",
  contract_signing_source_required: "Läs den aktuella avtalsfilen och bilagorna. Om underlaget saknas, kontakta uthyraren.",
  signing_challenge_not_found: "Signeringskoden hittades inte.",
  signing_challenge_already_used: "Signeringskoden har redan använts.",
  signing_challenge_cancelled: "Signeringskoden har ersatts av en ny kod.",
  signing_challenge_expired: "Signeringskoden har gått ut.",
  signing_challenge_locked: "För många felaktiga försök. Begär en ny kod.",
  invalid_signing_code: "Fel signeringskod.",
  verified_email_required: "En verifierad e-postadress krävs för signering.",
  open_signing_session_missing: "Avtalet saknar en aktiv signeringssession.",
  contract_not_open_for_signing: "Avtalet är inte öppet för signering.",
  contract_party_not_signable: "Du är inte en osignerad part i avtalet.",
  contract_not_found: "Avtalet hittades inte.",
  contract_not_active: "Endast aktiva avtal kan sägas upp.",
  not_contract_party: "Du är inte part i avtalet.",
  termination_after_fixed_end: "Uppsägningen ligger efter avtalets fasta slutdatum. Kontakta uthyraren för manuell bedömning.",
  termination_already_open: "Det finns redan en pågående uppsägning.",
  invitation_not_found: "Inbjudan är ogiltig.",
  invitation_already_used: "Inbjudan har redan använts.",
  invitation_expired: "Inbjudan har gått ut.",
  invitation_revoked: "Inbjudan gäller inte längre. Be administratören om en ny inbjudan.",
  invitation_locked: "Inbjudan är låst efter för många försök.",
  auth_user_not_found: "Auth-kontot hittades inte.",
  auth_email_not_verified: "E-postadressen är inte verifierad.",
  invitation_email_mismatch: "Inbjudan är bunden till en annan e-postadress.",
  user_already_exists: "Det finns redan ett konto för e-postadressen.",
  dedicated_application_command_required: "Denna ansökningsstatus kräver sitt särskilda arbetsflöde.",
  dedicated_contract_command_required: "Denna avtalsstatus kräver verifierad signering, aktivering eller uppsägning.",
  invalid_application_transition: "Ansökningens statusövergång är inte tillåten.",
  invalid_listing_transition: "Annonsens statusövergång är inte tillåten.",
  invalid_contract_transition: "Avtalets statusövergång är inte tillåten.",
  contract_not_signed: "Endast ett färdigsignerat avtal kan aktiveras.",
  countersign_or_final_pdf_missing: "Avtalet saknar motunderskrift eller låst slutlig PDF.",
  signature_or_evidence_chain_invalid: "Avtalets signeringsbevis är inte komplett.",
  active_reservation_missing: "Avtalet saknar en aktiv reservation.",
};

function normalizeRpcError(error: { message?: string; details?: string; hint?: string }): Error {
  const combined = [error.message, error.details, error.hint].filter(Boolean).join(" ");
  const key = Object.keys(DOMAIN_ERROR_MESSAGES).find((candidate) => combined.includes(candidate));
  return new Error(key ? DOMAIN_ERROR_MESSAGES[key] : error.message || "Databasoperationen misslyckades.");
}

async function rpc<T>(
  client: SupabaseClient,
  functionName: string,
  params: Record<string, unknown>
): Promise<T> {
  const { data, error } = await client.rpc(functionName, params);
  if (error) throw normalizeRpcError(error);
  return data as T;
}

export interface SubmittedApplicationResult {
  applicationId: string;
  listingId: string;
  status: "SUBMITTED";
  snapshotHash: string;
  isInternalTransfer: boolean;
}

export async function submitRentalApplication(input: {
  listingId: string;
  personId: string;
  payload: Record<string, unknown>;
  idempotencyKey: string;
  requestHash: string;
}): Promise<SubmittedApplicationResult> {
  const client = await createServerSupabaseClient();
  const receipt = await rpc<SubmittedApplicationResult>(client, "submit_rental_application", {
    p_listing_id: input.listingId,
    p_person_id: input.personId,
    p_payload: input.payload,
    p_idempotency_key: input.idempotencyKey,
    p_request_hash: input.requestHash,
  });
  if (!receipt || typeof receipt.applicationId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(receipt.applicationId) ||
      receipt.listingId !== input.listingId || receipt.status !== "SUBMITTED" ||
      typeof receipt.snapshotHash !== "string" || !/^[a-f0-9]{64}$/i.test(receipt.snapshotHash) ||
      typeof receipt.isInternalTransfer !== "boolean" ||
      (typeof input.payload.isInternalTransfer === "boolean" && receipt.isInternalTransfer !== input.payload.isInternalTransfer)) {
    throw new Error("Ansökans sparade kvittens kunde inte verifieras. Kontrollera Mina ansökningar innan du försöker igen.");
  }
  return receipt;
}

export async function withdrawRentalApplication(applicationId: string, personId: string, operationId: string,
  viewings: { id: string; version: number; status: "BOOKED" | "WAITLISTED"; choice: "keep" | "cancel" }[],
) {
  const client = await createServerSupabaseClient();
  const receipt = await rpc<Record<string, unknown>>(client, "withdraw_rental_application", {
    p_application_id: applicationId,
    p_person_id: personId,
    p_reason: null,
    p_operation_id: operationId,
    p_viewings: viewings,
  });
  const kept = viewings.filter(viewing => viewing.choice === "keep").length;
  if (receipt?.applicationId !== applicationId || receipt.operationId !== operationId || receipt.status !== "WITHDRAWN"
      || receipt.kept !== kept || receipt.cancelled !== viewings.length - kept) {
    throw new Error("Återkallelsen kunde inte bekräftas. Kontrollera ansökan och Mina visningar innan du försöker igen.");
  }
  return receipt;
}

export async function reconcileUnsignedRentalReservations() {
  const admin = createAdminClient();
  return rpc<{ checked: number; expired: number; requiresReview: number }>(
    admin, "reconcile_unsigned_rental_reservations", { p_limit: 25 },
  );
}

export async function reviewRentalOffer(applicationId: string) {
  const client = await createServerSupabaseClient();
  return rpc<{ applicationVersion: number; rent: number | null; startsAt: string; deposit: number | null; noticePeriodMonths: number | null } | null>(
    client, "review_current_rental_offer", { p_application_id: applicationId },
  );
}

export async function sendRentalOffer(input: {
  applicationId: string;
  expiresAt: Date;
  expectedApplicationVersion: number;
  reviewedTerms: { rent: string; startsAt: string; deposit: string | null; noticePeriodMonths: number | null };
}) {
  const client = await createServerSupabaseClient();
  if (!Number.isFinite(input.expiresAt.getTime()) || input.expiresAt.getTime() <= Date.now()) {
    throw new Error("Erbjudandets svarstid måste ligga i framtiden.");
  }
  const receipt = await rpc<Record<string, unknown>>(client, "send_reviewed_rental_offer", {
    p_application_id: input.applicationId,
    p_expires_at: input.expiresAt.toISOString(),
    p_expected_application_version: input.expectedApplicationVersion,
    p_expected_rent: input.reviewedTerms.rent,
    p_expected_starts_at: input.reviewedTerms.startsAt,
    p_expected_deposit: input.reviewedTerms.deposit,
    p_expected_notice_period_months: input.reviewedTerms.noticePeriodMonths,
  });
  const expiresAt = typeof receipt?.expiresAt === "string" ? utcTimestampForClient(receipt.expiresAt) : undefined;
  if (!receipt || receipt.applicationId !== input.applicationId || receipt.status !== "SENT" ||
      typeof receipt.offerId !== "string" || !receipt.offerId || !expiresAt ||
      Math.abs(Date.parse(expiresAt) - input.expiresAt.getTime()) > 1) {
    throw new Error("Erbjudandet kunde inte bekräftas. Kontrollera ansökan innan du försöker igen.");
  }
  return receipt;
}

export interface AcceptedOfferResult {
  offerId: string;
  status: "ACCEPTED";
  contractId: string;
  contractNumber: string;
  reservationId: string;
  terminationId: null;
  internalTransferPending: boolean;
}

export async function acceptRentalOffer(input: {
  offerId: string;
  personId: string;
  startDate?: Date;
  idempotencyKey: string;
  requestHash: string;
}): Promise<AcceptedOfferResult> {
  const client = await createServerSupabaseClient();
  const receipt = await rpc<AcceptedOfferResult>(client, "accept_rental_offer", {
    p_offer_id: input.offerId,
    p_person_id: input.personId,
    p_start_date: input.startDate?.toISOString() ?? null,
    p_idempotency_key: input.idempotencyKey,
    p_request_hash: input.requestHash,
  });
  if (!receipt || receipt.status !== "ACCEPTED" || receipt.offerId !== input.offerId || !receipt.contractId || !receipt.reservationId) {
    throw new Error("Erbjudandets svar kunde inte bekräftas. Kontrollera ansökan innan du försöker igen.");
  }
  return receipt;
}

export async function declineRentalOffer(input: {
  offerId: string;
  personId: string;
  idempotencyKey: string;
  requestHash: string;
}) {
  const client = await createServerSupabaseClient();
  return rpc<Record<string, unknown>>(client, "decline_rental_offer", {
    p_offer_id: input.offerId,
    p_person_id: input.personId,
    p_idempotency_key: input.idempotencyKey,
    p_request_hash: input.requestHash,
  });
}

export interface TerminationRequestResult {
  terminationId: string;
  status: "REQUESTED";
  effectiveEndDate: string;
  contractStatus: "ACTIVE";
}

export async function requestRentalContractTermination(input: {
  contractId: string;
  personId: string;
  desiredMoveOutDate: Date;
  reason?: string;
  isInternalTransfer?: boolean;
  newContractId?: string;
  idempotencyKey: string;
  requestHash: string;
}): Promise<TerminationRequestResult> {
  const client = await createServerSupabaseClient();
  return rpc(client, "request_contract_termination", {
    p_contract_id: input.contractId,
    p_person_id: input.personId,
    p_desired_move_out_date: input.desiredMoveOutDate.toISOString(),
    p_reason: input.reason ?? null,
    p_is_internal_transfer: input.isInternalTransfer ?? false,
    p_new_contract_id: input.newContractId ?? null,
    p_idempotency_key: input.idempotencyKey,
    p_request_hash: input.requestHash,
  });
}

export interface SigningChallengeResult {
  challengeId: string;
  signingSessionId: string;
  contractVersionId: string;
  documentHash: string;
  email: string;
  expiresAt: string;
  retryAt?: string;
  deliveryConfirmed?: boolean;
}

export async function confirmSigningChallengeDelivery(challengeId: string) {
  const delivered = await rpc<boolean>(createAdminClient(), "confirm_signing_challenge_delivery", {
    p_challenge_id: challengeId,
  });
  if (delivered !== true) throw new Error("Signeringskoden hann bli inaktuell. Begär en ny kod.");
}

export async function createEmailSigningChallenge(input: {
  contractId: string;
  personId: string;
  codeHash: string;
  destinationHash: string;
  expiresAt: Date;
  operation?: { id: string; documentHash: string };
}): Promise<SigningChallengeResult> {
  const admin = createAdminClient();
  if (input.operation) {
    const challenge = await rpc<SigningChallengeResult & { rateLimited?: boolean; restartRequired?: boolean }>(
      admin, "begin_resumable_signing_delivery", {
        p_contract_id: input.contractId,
        p_person_id: input.personId,
        p_document_hash: input.operation.documentHash,
        p_operation_id: input.operation.id,
        p_code_hash: input.codeHash,
        p_destination_hash: input.destinationHash,
        p_expires_at: input.expiresAt.toISOString(),
      },
    );
    if (challenge.restartRequired) throw new SigningCodeRestartRequired();
    const retryAt = utcTimestampForClient(challenge.retryAt);
    if (challenge.rateLimited) {
      if (retryAt) throw new SigningCodeRateLimitError(retryAt);
      throw new Error("För många kodförfrågningar. Försök igen senare.");
    }
    return { ...challenge, retryAt };
  }
  const { data: limit, error: limitError } = await admin.rpc("consume_rate_limit", {
    p_scope: "signing_otp_issue", p_subject: input.personId, p_limit: 5, p_window_seconds: 600,
  });
  if (limitError || !limit) throw new Error("Signeringskoden kunde inte begäras just nu. Försök igen senare.");
  const retryAt = utcTimestampForClient(limit.resetAt);
  if (!limit.allowed) {
    if (retryAt) throw new SigningCodeRateLimitError(retryAt);
    throw new Error("För många kodförfrågningar. Försök igen senare.");
  }
  const challenge = await rpc<SigningChallengeResult>(admin, "create_signing_challenge", {
    p_contract_id: input.contractId,
    p_person_id: input.personId,
    p_code_hash: input.codeHash,
    p_destination_hash: input.destinationHash,
    p_expires_at: input.expiresAt.toISOString(),
  });
  return { ...challenge, ...(limit.remaining === 0 && retryAt ? { retryAt } : {}) };
}

export async function verifyEmailSigningChallenge(input: {
  challengeId: string;
  contractId: string;
  documentHash: string;
  codeHash: string;
  ip?: string;
  userAgent?: string;
}) {
  const client = await createServerSupabaseClient();
  const result = await rpc<{ ok?: boolean; error?: string; [key: string]: unknown }>(
    client,
    "verify_contract_source_signing_challenge",
    {
      p_challenge_id: input.challengeId,
      p_contract_id: input.contractId,
      p_document_hash: input.documentHash,
      p_code_hash: input.codeHash,
      p_ip: input.ip ?? null,
      p_user_agent: input.userAgent ?? null,
    }
  );
  if (result.ok === false) {
    throw new Error(DOMAIN_ERROR_MESSAGES[result.error ?? ""] ?? "Signeringskoden kunde inte verifieras.");
  }
  return result;
}

export class InvitationClaimRejected extends Error {}

export async function claimInvitation(input: { tokenHash: string; authUserId: string; requireBoundAuth?: boolean }) {
  const result = await rpc<{
    ok: boolean;
    error?: string;
    userId?: string;
    personId?: string;
    organizationId?: string;
    invitationId?: string;
  }>(createAdminClient(), input.requireBoundAuth ? "claim_bound_invitation" : "claim_invitation", {
    p_token_hash: input.tokenHash,
    p_auth_user_id: input.authUserId,
  });
  if (!result || typeof result.ok !== "boolean") throw new Error("Aktiveringen kunde inte bekräftas.");
  if (result.ok === false) {
    if (!result.error || !Object.hasOwn(DOMAIN_ERROR_MESSAGES, result.error)) throw new Error("Aktiveringen kunde inte bekräftas.");
    const message = DOMAIN_ERROR_MESSAGES[result.error];
    throw new InvitationClaimRejected(message ?? "Inbjudan kunde inte aktiveras.");
  }
  if (!result.userId || !result.personId || !result.organizationId || !result.invitationId) {
    throw new Error("Aktiveringen kunde inte bekräftas.");
  }
  return {
    userId: result.userId,
    personId: result.personId,
    organizationId: result.organizationId,
    invitationId: result.invitationId,
  };
}

export async function changeRentalApplicationStatus(input: {
  applicationId: string;
  expectedStatus: string;
  toStatus: string;
  comment?: string;
}) {
  const client = await createServerSupabaseClient();
  return rpc<Record<string, unknown>>(client, "change_application_status", {
    p_application_id: input.applicationId,
    p_expected_status: input.expectedStatus,
    p_to_status: input.toStatus,
    p_comment: input.comment ?? null,
  });
}

export async function readListingPublicationReadiness(listingId: string) {
  const client = await createServerSupabaseClient();
  const readiness = await rpc<{
    updatedAt: string;
    mediaRevision: string;
    media: { id: string; kind: string; url: string; caption: string | null; captionVersion: number; sortOrder: number }[];
    moveInDate?: string | null;
    blockers: string[];
    visibleFrom: string | null;
    visible: boolean;
  } | null>(client, "current_listing_publication_readiness", { p_listing_id: listingId });
  return readiness && {
    ...readiness,
    blockers: readiness.blockers.map(code => DOMAIN_ERROR_MESSAGES[code] ?? "Publiceringskraven är inte uppfyllda."),
  };
}

export class ListingStatusUnconfirmedError extends Error {
  constructor() {
    super("Annonsens statusändring kunde inte bekräftas. Försök bekräfta samma ändring igen.");
  }
}

export async function changeRentalListingStatus(input: {
  listingId: string;
  expectedStatus: string;
  toStatus: string;
  expectedUpdatedAt: string;
  operationId: string;
  expectedMediaRevision?: string;
}) {
  const client = await createServerSupabaseClient();
  const { data, error, status } = await client.rpc("change_listing_status_once", {
    p_listing_id: input.listingId,
    p_expected_status: input.expectedStatus,
    p_to_status: input.toStatus,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_expected_media_revision: input.expectedMediaRevision ?? null,
    p_operation_id: input.operationId,
  }).then(undefined, () => { throw new ListingStatusUnconfirmedError(); });
  if (error) {
    // PostgREST maps a definitive PostgreSQL no-data error to HTTP 500.
    if (error.code !== "P0002" && (status === 0 || status >= 500)) throw new ListingStatusUnconfirmedError();
    throw normalizeRpcError(error);
  }
  if (data?.listingId !== input.listingId || data?.status !== input.toStatus || typeof data?.slug !== "string") {
    throw new ListingStatusUnconfirmedError();
  }
  return data as {
    listingId: string;
    unitId: string;
    slug: string;
    title: string;
    status: string;
  };
}

export async function completeRentalUnitListings(input: {
  unitId: string;
  reason: string;
}) {
  const client = await createServerSupabaseClient();
  return rpc<number>(client, "complete_unit_listings", {
    p_unit_id: input.unitId,
    p_reason: input.reason,
  });
}

export async function changeRentalContractStatus(input: {
  contractId: string;
  expectedStatus: string;
  toStatus: string;
  comment?: string;
}) {
  const client = await createServerSupabaseClient();
  return rpc<{
    contractId: string;
    contractNumber: string;
    unitId: string;
    status: string;
  }>(client, "change_contract_status", {
    p_contract_id: input.contractId,
    p_expected_status: input.expectedStatus,
    p_to_status: input.toStatus,
    p_comment: input.comment ?? null,
  });
}

export async function createRentalContractVersion(input: {
  contractId: string;
  content: Record<string, unknown>;
  documentHash: string;
  expectedContractVersion: number;
}) {
  const client = await createServerSupabaseClient();
  return rpc<Record<string, unknown>>(client, "create_contract_version", {
    p_contract_id: input.contractId,
    p_content: input.content,
    p_document_hash: input.documentHash,
    p_expected_contract_version: input.expectedContractVersion,
  });
}

export async function activateSignedRentalContract(input: {
  contractId: string;
  idempotencyKey: string;
  requestHash: string;
}) {
  const client = await createServerSupabaseClient();
  const receipt = await rpc<{
    contractId: string;
    status: "ACTIVE";
    moveInCreated: boolean;
  }>(client, "activate_signed_contract", {
    p_contract_id: input.contractId,
    p_idempotency_key: input.idempotencyKey,
    p_request_hash: input.requestHash,
  });
  if (!receipt || receipt.contractId !== input.contractId || receipt.status !== "ACTIVE" || receipt.moveInCreated !== true) {
    throw new Error("Avtalsaktiveringen kunde inte bekräftas. Kontrollera avtalet innan du försöker igen.");
  }
  return receipt;
}
