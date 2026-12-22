import { getBranding } from "@/lib/branding";
import { cleanEnvValue } from "@/lib/env-value";
import { cleanEmailSubject, renderFaddeboEmail, type RenderedEmail } from "@/lib/email-templates";
import { getMaintenanceStatusLabel, isMaintenanceStatus } from "@/lib/status-labels";

export interface SendEmailInput {
  from?: string;
  to: string;
  subject: string;
  html: string;
  text?: string;
  /** Frozen with new outbox payloads; never added retroactively to old retries. */
  replyTo?: string;
  idempotencyKey?: string;
  requireProvider?: true;
}

export interface MaintenanceEmailInput {
  requestId: string;
  guest?: boolean;
  requestNumber: string;
  title: string;
  description: string;
  category: string;
  status?: string;
  scheduleChange?: string;
  isEmergency: boolean;
  reporterName?: string;
  reporterEmail?: string | null;
  reporterPhone?: string | null;
  location?: string;
}

export function resolveEmailFrom(): string {
  const configuredFrom = cleanEnvValue(process.env.EMAIL_FROM);
  // Match the complete mailbox: a suffix or another address in the display
  // name must not pass the canonical FaddeBo sender check.
  return configuredFrom && /^FaddeBo\s*<info@faddebo\.se>$/i.test(configuredFrom)
    ? configuredFrom
    : "FaddeBo <info@faddebo.se>";
}

function providerFailure(deliveryFailure: "permanent" | "temporary" | "unknown", status?: number) {
  return Object.assign(new Error(`E-postleveransen kunde inte bekräftas.${status ? " HTTP " + status : ""}`), { deliveryFailure });
}

export async function sendEmail(input: SendEmailInput): Promise<string | undefined> {
  const apiKey = cleanEnvValue(process.env.RESEND_API_KEY);
  const from = input.from ?? resolveEmailFrom();

  if (!apiKey) {
    if (input.requireProvider) throw new Error("E-posttjänsten är inte konfigurerad.");
    if (
      process.env.VERCEL_ENV !== "production" &&
      (process.env.NODE_ENV !== "production" || process.env.EMAIL_LOG_LINKS === "true")
    ) {
      console.info(`[email-disabled] to=${input.to} subject=${cleanEmailSubject(input.subject)}`);
      if (input.text) console.info(input.text);
      return;
    }
    throw new Error("RESEND_API_KEY saknas i produktion.");
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      ...(input.idempotencyKey && { "Idempotency-Key": input.idempotencyKey }),
    },
    body: JSON.stringify({
      from,
      to: [input.to],
      subject: cleanEmailSubject(input.subject),
      html: input.html,
      text: input.text,
      ...(input.replyTo ? { reply_to: input.replyTo } : {}),
    }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => { throw providerFailure("unknown"); });

  if (!response.ok) {
    // Only a rate-limit refusal positively excludes a prior acceptance on retry.
    if (response.status === 429) throw providerFailure("temporary", response.status);
    if (response.status >= 500 || [408, 409].includes(response.status)) throw providerFailure("unknown", response.status);
    throw providerFailure("permanent", response.status);
  }
  const receipt = await response.json().catch(() => null);
  if (typeof receipt?.id === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(receipt.id)) {
    return receipt.id.toLowerCase();
  }
  if (input.requireProvider) throw providerFailure("unknown");
}

function addressedEmail(to: string, rendered: RenderedEmail, idempotencyKey?: string): SendEmailInput {
  return { from: resolveEmailFrom(), to, replyTo: getBranding().supportEmail, ...rendered, ...(idempotencyKey ? { idempotencyKey } : {}) };
}

export async function sendInvitationEmail(to: string, url: string, idempotencyKey?: string): Promise<void> {
  await sendEmail(addressedEmail(to, renderFaddeboEmail("tenant-invitation", { actionUrl: url }), idempotencyKey));
}

export async function sendStaffAccountEmail(to: string, url: string, roleName: string): Promise<void> {
  await sendEmail(addressedEmail(to, renderFaddeboEmail("staff-account", { actionUrl: url, roleName })));
}

export async function sendPasswordResetEmail(to: string, url: string): Promise<void> {
  await sendEmail(addressedEmail(to, renderFaddeboEmail("password-reset", { actionUrl: url })));
}

export function renderGuestMaintenanceReplyEmail(to: string, reference: string, body: string, idempotencyKey: string): SendEmailInput {
  return { ...addressedEmail(to, renderFaddeboEmail("guest-maintenance-reply", { reference, body }), idempotencyKey), requireProvider: true };
}

export function renderMaintenanceReceiptEmail(to: string, input: MaintenanceEmailInput, idempotencyKey?: string): SendEmailInput {
  if(input.guest) return addressedEmail(to,renderFaddeboEmail("guest-maintenance-received",{reference:input.requestNumber}),idempotencyKey);
  return addressedEmail(to, renderFaddeboEmail("maintenance-received", {
    ...input,
    actionUrl: `${getBranding().appUrl}/mina-sidor/felanmalan/${encodeURIComponent(input.requestId)}`,
  }), idempotencyKey);
}

export async function sendMaintenanceReceiptEmail(to: string, input: MaintenanceEmailInput, idempotencyKey?: string): Promise<void> {
  await sendEmail(renderMaintenanceReceiptEmail(to, input, idempotencyKey));
}

export function renderMaintenanceInternalAlertEmail(to: string, input: MaintenanceEmailInput, idempotencyKey?: string): SendEmailInput {
  return addressedEmail(to, renderFaddeboEmail("maintenance-internal", {
    ...input,
    actionUrl: `${getBranding().appUrl}/admin/felanmalan`,
  }), idempotencyKey);
}

export async function sendMaintenanceInternalAlertEmail(to: string, input: MaintenanceEmailInput, idempotencyKey?: string): Promise<void> {
  await sendEmail(renderMaintenanceInternalAlertEmail(to, input, idempotencyKey));
}

export function renderMaintenanceStatusEmail(to: string, input: MaintenanceEmailInput, idempotencyKey?: string): SendEmailInput {
  const statusLabel = isMaintenanceStatus(input.status)
    ? getMaintenanceStatusLabel(input.status, "tenant")
    : input.status ?? "Uppdaterad";
  if (input.guest) return addressedEmail(to, renderFaddeboEmail("guest-maintenance-status", { reference: input.requestNumber, statusLabel, scheduleChange: input.scheduleChange }), idempotencyKey);
  return addressedEmail(to, renderFaddeboEmail("maintenance-status", {
    requestNumber: input.requestNumber,
    statusLabel,
    scheduleChange: input.scheduleChange,
    actionUrl: `${getBranding().appUrl}/mina-sidor/felanmalan/${encodeURIComponent(input.requestId)}`,
  }), idempotencyKey);
}

export async function sendMaintenanceStatusEmail(to: string, input: MaintenanceEmailInput): Promise<void> {
  await sendEmail(renderMaintenanceStatusEmail(to, input));
}

const portalNotificationTemplates = {
  application_received: "application-received",
  application_status: "application-status",
  application_supplement_requested: "application-supplement",
  offer_sent: "offer-sent",
  contract_sent: "contract-ready",
  contract_signed: "contract-signed",
  maintenance_reply: "maintenance-reply",
  viewing_waitlist_promoted: "viewing-waitlist-promoted",
  message_received: "message-received",
  notification_received: "notification-received",
  viewing_booked: "viewing-booked",
  viewing_waitlisted: "viewing-waitlisted",
  viewing_cancelled: "viewing-cancelled",
  viewing_updated: "viewing-updated",
  invoice_available: "invoice-available",
} as const;

export type PortalNotificationEmailKind = keyof typeof portalNotificationTemplates;

export function isPortalNotificationEmailKind(value: string): value is PortalNotificationEmailKind {
  return Object.prototype.hasOwnProperty.call(portalNotificationTemplates, value);
}

/** No message or notification body is accepted: private details stay in the portal. */
export function renderPortalNotificationEmail(
  kind: PortalNotificationEmailKind,
  to: string,
  input: { url: string },
  idempotencyKey?: string
): SendEmailInput {
  if (!isPortalNotificationEmailKind(kind)) throw new Error("Okänd aviseringsmall.");
  return addressedEmail(to, renderFaddeboEmail(portalNotificationTemplates[kind], { actionUrl: input.url }), idempotencyKey);
}

export function renderInterestMail(to:string,reference:string,internal:boolean,idempotencyKey:string):SendEmailInput {
  return addressedEmail(to,internal?renderFaddeboEmail("interest-internal",{reference,actionUrl:getBranding().appUrl+"/admin/intresseanmalningar"}):renderFaddeboEmail("interest-received",{reference}),idempotencyKey);
}
