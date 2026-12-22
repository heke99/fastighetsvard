import "server-only";
import { createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

export const PORTAL_MAIL_KINDS = [
  "application_received", "application_supplement_requested", "offer_sent", "offer_withdrawn",
  "contract_sent", "maintenance_reply", "viewing_waitlist_promoted",
  "message_received", "viewing_booked", "viewing_waitlisted", "viewing_cancelled", "viewing_updated",
] as const;
export type PortalMailKind = typeof PORTAL_MAIL_KINDS[number];
export type PortalMailDeliveryKind = Exclude<PortalMailKind, "offer_withdrawn"> | "notification_received";

export interface PortalMailJob {
  id: string;
  organizationId: string;
  aggregateId: string;
  eventType: "portal.mail.notification" | "portal.mail.message" | "portal.mail.viewing";
  attemptCount: number;
  payload: { kind: PortalMailKind; personId: string; bookingStatus?: string; firstAttemptAt?: string; frozenEmail?: string; providerId?: string; originalJobId?: string; offerMailbox?: string };
}

/** Source IDs remain authoritative; caller-provided text/URLs never become email. */
export async function getPortalMailContext(job: PortalMailJob): Promise<{ email: string; kind: PortalMailDeliveryKind; path: string } | null> {
  const admin = createAdminClient();
  const kind = job.payload?.kind;
  const personId = job.payload?.personId;
  if (!PORTAL_MAIL_KINDS.includes(kind) || !personId) throw new Error("portal_mail_payload_invalid");
  let path: string;
  let deliveryKind: PortalMailDeliveryKind = kind === "offer_withdrawn" ? "notification_received" : kind;
  let originalMailbox: { jobId: string; digest: string } | undefined;
  let optionalMessage = false;
  let staffBatch = false;
  if (job.eventType === "portal.mail.notification") {
    const { data, error } = await admin.from("Notification")
      .select("id,eventType,personId,relatedEntityType,relatedEntityId,offerId")
      .eq("organizationId", job.organizationId).eq("id", job.aggregateId).eq("personId", personId).maybeSingle();
    if (error) throw new Error("portal_mail_source_unavailable");
    if (!data || data.eventType !== kind) return null;
    const paths: Partial<Record<PortalMailKind, string>> = {
      application_received: "/mina-sidor/ansokningar", application_supplement_requested: "/mina-sidor/ansokningar",
      offer_sent: "/mina-sidor/ansokningar", offer_withdrawn: "/mina-sidor/ansokningar", contract_sent: "/mina-sidor/avtal",
      maintenance_reply: "/mina-sidor/felanmalan", viewing_waitlist_promoted: "/mina-sidor/visningar",
      viewing_updated: "/mina-sidor/visningar",
    };
    const destination = paths[kind];
    if (!destination) return null;
    path = destination;
    if (kind === "offer_withdrawn" && process.env.FADDEBO_OFFER_WITHDRAWAL_MAIL_ENABLED !== "true") return null;
    if (kind === "offer_withdrawn" || (kind === "offer_sent" && (data.offerId || data.relatedEntityType === "application"))) {
      if (!data.offerId || data.relatedEntityType !== "application" || !data.relatedEntityId) return null;
      const offer = await admin.from("Offer").select("id,status,expiresAt")
        .eq("organizationId", job.organizationId).eq("personId", personId)
        .eq("id", data.offerId).eq("applicationId", data.relatedEntityId).maybeSingle();
      if (offer.error) throw new Error("portal_mail_source_unavailable");
      if (kind === "offer_sent") {
        if (offer.data?.status !== "SENT") return null;
        const value = offer.data.expiresAt;
        const expiry = Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : value + "Z");
        if (!Number.isFinite(expiry) || expiry <= Date.now()) return null;
      } else {
        const originalId = job.payload.originalJobId;
        if (offer.data?.status !== "WITHDRAWN" || !originalId) return null;
        const original = await admin.from("OutboxEvent").select("aggregateId,payload")
          .eq("organizationId", job.organizationId).eq("id", originalId)
          .eq("eventType", "portal.mail.notification").eq("status", "COMPLETED").maybeSingle();
        if (original.error) throw new Error("portal_mail_source_unavailable");
        const proof = original.data?.payload;
        if (proof?.personId !== personId || proof?.kind !== "offer_sent" || proof?.deliveryOutcome !== "sent"
          || proof?.providerStatus !== "delivered" || !proof?.providerEvents?.delivered || !proof?.offerMailbox) return null;
        const notice = await admin.from("Notification").select("id")
          .eq("organizationId", job.organizationId).eq("personId", personId).eq("id", original.data!.aggregateId)
          .eq("eventType", "offer_sent").eq("offerId", data.offerId)
          .eq("relatedEntityType", "application").eq("relatedEntityId", data.relatedEntityId).maybeSingle();
        if (notice.error) throw new Error("portal_mail_source_unavailable");
        if (!notice.data) return null;
        originalMailbox = { jobId: originalId, digest: proof.offerMailbox };
      }
      path += `/${encodeURIComponent(data.relatedEntityId)}`;
    }
    // Older notifications do not carry a stable action source ID.
    // A delayed queue must not claim an offer, signature, supplement or viewing
    // is still pending, or infer it from another current record for this person.
    if (["application_supplement_requested", "offer_sent", "contract_sent", "viewing_waitlist_promoted"].includes(kind)) {
      deliveryKind = "notification_received";
    }
    if (kind === "viewing_updated") {
      if (data.relatedEntityType !== "viewing" || !data.relatedEntityId) return null;
      const current = await admin.from("Viewing").select("id").eq("organizationId", job.organizationId)
        .eq("id", data.relatedEntityId).is("cancelledAt", null).gt("startsAt", new Date().toISOString()).maybeSingle();
      if (current.error) throw new Error("portal_mail_source_unavailable");
      if (!current.data) return null;
      const booking = await admin.from("ViewingAttendee").select("id").eq("viewingId", current.data.id)
        .eq("personId", personId).in("status", ["BOOKED", "WAITLISTED"]).maybeSingle();
      if (booking.error) throw new Error("portal_mail_source_unavailable");
      if (!booking.data) return null;
    }
    if (kind === "maintenance_reply" && data.relatedEntityType === "maintenance_request" && data.relatedEntityId) {
      // Verify current ownership before linking a specific protected resource.
      const request = await admin.from("MaintenanceRequest").select("id")
        .eq("organizationId", job.organizationId).eq("id", data.relatedEntityId).eq("personId", personId).maybeSingle();
      if (request.error) throw new Error("portal_mail_source_unavailable");
      if (!request.data) return null;
      path += `/${encodeURIComponent(data.relatedEntityId)}`;
    }
  } else if (job.eventType === "portal.mail.message") {
    if (kind !== "message_received") return null;
    const { data, error } = await admin.from("Message").select("id,isImportant,staffMessageBatchId,readAt")
      .eq("organizationId", job.organizationId).eq("id", job.aggregateId).eq("recipientPersonId", personId).maybeSingle();
    if (error) throw new Error("portal_mail_source_unavailable");
    if (!data) return null;
    staffBatch = Boolean(data.staffMessageBatchId);
    if (staffBatch && data.readAt) return null;
    optionalMessage = !data.isImportant;
    path = "/mina-sidor/meddelanden";
  } else if (job.eventType === "portal.mail.viewing") {
    const expected = { viewing_booked: "BOOKED", viewing_waitlisted: "WAITLISTED", viewing_cancelled: "CANCELLED" }[kind as "viewing_booked" | "viewing_waitlisted" | "viewing_cancelled"];
    if (!expected || job.payload.bookingStatus !== expected) return null;
    const booking = await admin.from("ViewingAttendee").select("id,viewingId,status")
      .eq("id", job.aggregateId).eq("personId", personId).maybeSingle();
    if (booking.error) throw new Error("portal_mail_source_unavailable");
    if (!booking.data || booking.data.status !== expected) return null;
    const viewing = await admin.from("Viewing").select("id,startsAt")
      .eq("id", booking.data.viewingId).eq("organizationId", job.organizationId).maybeSingle();
    if (viewing.error) throw new Error("portal_mail_source_unavailable");
    if (!viewing.data) return null;
    const startsAt = /(?:Z|[+-]\d{2}:\d{2})$/.test(viewing.data.startsAt)
      ? viewing.data.startsAt : `${viewing.data.startsAt}Z`;
    const startsAtMs = Date.parse(startsAt);
    if (!Number.isFinite(startsAtMs) || startsAtMs <= Date.now()) return null;
    path = "/mina-sidor/visningar";
  } else {
    throw new Error("portal_mail_event_invalid");
  }

  const person = await admin.from("Person").select("id,email,gdprAnonymizedAt,optionalNotificationsEnabled,protectedIdentity")
    .eq("organizationId", job.organizationId).eq("id", personId).maybeSingle();
  if (person.error) throw new Error("portal_mail_recipient_unavailable");
  const email = person.data?.email?.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || person.data?.gdprAnonymizedAt
    || (staffBatch && person.data?.protectedIdentity !== false)
    || (optionalMessage && !person.data?.optionalNotificationsEnabled)) return null;
  if (originalMailbox && originalMailbox.digest !== createHash("sha256").update(originalMailbox.jobId + ":" + email).digest("hex")) return null;
  const account = await admin.from("User").select("id,email,emailVerifiedAt")
    .eq("organizationId", job.organizationId).eq("personId", personId).eq("isActive", true)
    .eq("email", email).not("emailVerifiedAt", "is", null).maybeSingle();
  if (account.error) throw new Error("portal_mail_recipient_unavailable");
  if (!account.data?.emailVerifiedAt || account.data.email.trim().toLowerCase() !== email) return null;
  if (staffBatch) {
    const current = await admin.rpc("staff_mail_is_current", {
      p_org: job.organizationId, p_job: job.id, p_person: personId, p_mailbox: email,
    });
    if (current.error) throw new Error("portal_mail_source_unavailable");
    if (current.data !== true) return null;
  }
  return { email, kind: deliveryKind, path };
}
