import { afterEach, describe, expect, it, vi } from "vitest";
import { EMAIL_TEMPLATE_PREVIEWS, renderFaddeboEmail } from "@/lib/email-templates";
import {
  isPortalNotificationEmailKind,
  renderMaintenanceInternalAlertEmail,
  renderMaintenanceReceiptEmail,
  renderPortalNotificationEmail,
  resolveEmailFrom,
  sendEmail,
  sendInvitationEmail,
  sendMaintenanceStatusEmail,
  sendPasswordResetEmail,
  sendStaffAccountEmail,
} from "@/lib/email";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function captureTransport() {
  vi.stubEnv("RESEND_API_KEY", "test-not-a-real-key");
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
  vi.stubGlobal("fetch", fetch);
  const bodyAt = (index: number) => JSON.parse(fetch.mock.calls[index][1].body as string);
  return { fetch, bodyAt };
}

describe("FaddeBo transactional templates", () => {
  it.each(EMAIL_TEMPLATE_PREVIEWS)("renders $id as a complete Swedish HTML and plain-text email", ({ id, variables }) => {
    const email = renderFaddeboEmail(id, variables);
    expect(email.html).toMatch(/^<!doctype html>/);
    expect(email.html).toContain('<html lang="sv"');
    expect(email.html).toContain('role="presentation"');
    expect(email.html.match(/<h1 /g)).toHaveLength(1);
    expect(email.html).toContain("info@faddebo.se");
    expect(email.html).toContain("Östgöta El Teknik AB");
    expect(email.text).toContain("info@faddebo.se");
    expect(email.text).not.toMatch(/<\/?(?:p|div|table|a)\b/);
    expect(email.html).not.toMatch(/<script\b|<img\b|display:\s*(grid|flex)|localhost/);
    expect(Buffer.byteLength(email.html)).toBeLessThan(40_000);
    expect(email.subject).not.toMatch(/[\r\n]/);
    if ("actionUrl" in variables) {
      expect(email.text).toContain(variables.actionUrl);
      expect(email.html).toContain("Om knappen inte fungerar");
      expect(email.html.split(`href="${variables.actionUrl}"`)).toHaveLength(3);
    }
  });

  it("escapes dynamic content and query strings while preserving the readable plaintext", () => {
    const email = renderFaddeboEmail("maintenance-internal", {
      actionUrl: "https://faddebo.se/admin/felanmalan?ref=a&next=b",
      requestNumber: "123\r\nBcc: attacker@example.invalid",
      title: '<img src=x onerror="alert(1)">',
      category: "Vatten & värme",
      description: "Rad ett\n<script>alert(1)</script>",
      reporterName: 'Namn <a href="evil">',
      reporterEmail: "test@example.invalid",
      reporterPhone: "Ej angivet",
      isEmergency: false,
    });
    expect(email.html).not.toContain("<img");
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(email.html).toContain("?ref=a&amp;next=b");
    expect(email.text).toContain("Rad ett\n<script>alert(1)</script>");
    expect(email.subject).not.toMatch(/[\r\n]/);
  });

  it.each(["javascript:alert(1)", "data:text/html,test", "https://user:pass@faddebo.se/", "http://untrusted.example.invalid/", "https://faddebo.se/\nnext"])("rejects unsafe action links: %s", (actionUrl) => {
    expect(() => renderFaddeboEmail("message-received", { actionUrl })).toThrow();
  });

  it("permits local development links and preserves action parameters", () => {
    const email = renderFaddeboEmail("tenant-invitation", { actionUrl: "http://localhost:3000/aktivera/test?token=a&next=b" });
    expect(email.text).toContain("http://localhost:3000/aktivera/test?token=a&next=b");
    expect(email.html).toContain("?token=a&amp;next=b");
  });

  it("keeps signing codes out of subject and preview and rejects malformed codes", () => {
    const email = renderFaddeboEmail("signing-code", { code: "012345" });
    expect(email.subject).not.toContain("012345");
    expect(email.html.split("</div>")[0]).not.toContain("012345");
    expect(email.html).toContain("012345");
    expect(email.text).toContain("Din engångskod: 012345");
    expect(email.text).toContain("10 minuter");
    expect(() => renderFaddeboEmail("signing-code", { code: "<0000>" })).toThrow("sex siffror");
  });

  it("does not promise an unverified password-recovery expiry", () => {
    const email = renderFaddeboEmail("password-reset", { actionUrl: "https://faddebo.se/aterstall-losenord" });
    expect(email.text).not.toMatch(/en timme|60 minuter|14 dagar/);
  });

  it("distinguishes a waiting-list place from a confirmed booking", () => {
    const email = renderFaddeboEmail("viewing-waitlisted", { actionUrl: "https://faddebo.se/mina-sidor/visningar" });
    expect(email.subject).toContain("väntelistan");
    expect(email.text).toContain("ännu ingen bokad plats");
  });

  it("does not promise a reply action that the general inbox does not provide", () => {
    const email = renderFaddeboEmail("message-received", { actionUrl: "https://faddebo.se/mina-sidor/meddelanden" });
    expect(email.text).toContain("för att läsa det");
    expect(email.text).not.toMatch(/besvara|svara/);
  });
});

describe("existing send paths and immutable provider payloads", () => {
  it("connects invitations, staff activation and reset to the branded templates", async () => {
    const { bodyAt } = captureTransport();
    await sendInvitationEmail("fixture@example.invalid", "https://faddebo.se/aktivera/fixture");
    await sendStaffAccountEmail("fixture@example.invalid", "https://faddebo.se/aterstall-losenord", "Fastighetsvärd");
    await sendPasswordResetEmail("fixture@example.invalid", "https://faddebo.se/aterstall-losenord");
    for (let index = 0; index < 3; index++) {
      expect(bodyAt(index)).toMatchObject({ from: "FaddeBo <info@faddebo.se>", reply_to: "info@faddebo.se", to: ["fixture@example.invalid"] });
      expect(bodyAt(index).html).toContain('<html lang="sv"');
      expect(bodyAt(index).text.length).toBeGreaterThan(100);
    }
    expect(bodyAt(0).text).toContain("14 dagar");
    expect(bodyAt(1).text).toContain("Fastighetsvärd");
    expect(bodyAt(2).text).toContain("bortse från mejlet");
  });

  it("freezes recipient, sender, reply-to and idempotency key in maintenance renderers", () => {
    const input = { requestId: "fixture/id", requestNumber: "42", title: "Exempel", description: "Detaljer", category: "Övrigt", isEmergency: false };
    const receipt = renderMaintenanceReceiptEmail("fixture@example.invalid", input, "maintenance-mail/job-1");
    const internal = renderMaintenanceInternalAlertEmail("felanmalan@faddebo.se", input, "maintenance-mail/job-2");
    expect(receipt).toMatchObject({ from: "FaddeBo <info@faddebo.se>", to: "fixture@example.invalid", replyTo: "info@faddebo.se", idempotencyKey: "maintenance-mail/job-1" });
    expect(receipt.text).toContain("/mina-sidor/felanmalan/fixture%2Fid");
    expect(internal.to).toBe("felanmalan@faddebo.se");
    expect(internal.text).toContain("Detaljer");
  });

  it("does not add reply-to or re-render old frozen retries after configuration changes", async () => {
    const { fetch, bodyAt } = captureTransport();
    const frozen = { from: "FaddeBo <info@faddebo.se>", to: "fixture@example.invalid", subject: "Sparat ämne", html: "<p>Sparat innehåll</p>", text: "Sparat innehåll", idempotencyKey: "maintenance-mail/existing" };
    await sendEmail(frozen);
    vi.stubEnv("EMAIL_FROM", "Other <info@faddebo.se.example.invalid>");
    vi.stubEnv("BRAND_NAME", "Changed brand");
    await sendEmail(frozen);
    expect(bodyAt(0)).toEqual(bodyAt(1));
    expect(bodyAt(0)).not.toHaveProperty("reply_to");
    expect(fetch.mock.calls[1][1].headers["Idempotency-Key"]).toBe("maintenance-mail/existing");
  });

  it("passes the support reply-to only when it is part of the stored email", async () => {
    const { bodyAt } = captureTransport();
    const email = renderPortalNotificationEmail("message_received", "fixture@example.invalid", { url: "https://faddebo.se/mina-sidor/meddelanden" }, "notification-mail/new");
    await sendEmail(email);
    expect(bodyAt(0).reply_to).toBe("info@faddebo.se");
    expect(bodyAt(0).text).not.toContain("{{");
  });

  it("maps all active portal kinds and refuses unknown kinds", () => {
    const kinds = ["application_received", "application_supplement_requested", "offer_sent", "contract_sent", "maintenance_reply", "viewing_waitlist_promoted", "message_received", "notification_received", "viewing_booked", "viewing_waitlisted", "viewing_cancelled", "viewing_updated"];
    for (const kind of kinds) {
      expect(isPortalNotificationEmailKind(kind)).toBe(true);
      if (isPortalNotificationEmailKind(kind)) {
        const email = renderPortalNotificationEmail(kind, "fixture@example.invalid", { url: "https://faddebo.se/mina-sidor" });
        expect(email.html).toContain("https://faddebo.se/mina-sidor");
        expect(email.text).toContain("Av hänsyn till din integritet");
      }
    }
    expect(isPortalNotificationEmailKind("constructor")).toBe(false);
    expect(isPortalNotificationEmailKind("unknown")).toBe(false);
  });

  it("preserves the established fallback for a future status while safely escaping it", async () => {
    const { bodyAt } = captureTransport();
    await sendMaintenanceStatusEmail("fixture@example.invalid", { requestId: "fixture", requestNumber: "42", title: "Exempel", description: "Detaljer", category: "Övrigt", isEmergency: false, status: "FUTURE_STATUS <special>" });
    expect(bodyAt(0).subject).toContain("FUTURE_STATUS <special>");
    expect(bodyAt(0).text).toContain("FUTURE_STATUS <special>");
    expect(bodyAt(0).html).toContain("<strong>FUTURE_STATUS &lt;special&gt;</strong>");
    expect(bodyAt(0).html).not.toContain("<special>");
  });

  it.each(["Evil <info@faddebo.se.attacker.invalid>", "info@faddebo.se <attacker@example.invalid>", "FaddeBo <info@faddebo.se>\r\nBcc: attacker@example.invalid"])("rejects sender lookalikes: %s", (configured) => {
    vi.stubEnv("EMAIL_FROM", configured);
    expect(resolveEmailFrom()).toBe("FaddeBo <info@faddebo.se>");
  });

  it("surfaces provider rejection without claiming delivery", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-not-a-real-key");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("domain_not_verified", { status: 403 })));
    await expect(sendInvitationEmail("fixture@example.invalid", "https://faddebo.se/aktivera/fixture")).rejects.toThrow("403");
  });
});

describe("Resend transport receipt", () => {
  const input = { to: "fixture@example.invalid", subject: "Test", html: "<p>Test</p>", requireProvider: true as const };
  it("returns the provider ID", async () => {
    const { fetch } = captureTransport();
    const id = "00000000-0000-4000-8000-000000000001";
    fetch.mockResolvedValueOnce(Response.json({ id }));
    await expect(sendEmail(input)).resolves.toBe(id);
  });
  it.each([[422, "permanent"], [429, "temporary"], [503, "unknown"], [200, "unknown"]] as const)("classifies HTTP %s", async (status, deliveryFailure) => {
    const { fetch } = captureTransport();
    fetch.mockResolvedValueOnce(new Response(null, { status }));
    await expect(sendEmail(input)).rejects.toMatchObject({ deliveryFailure });
  });
  it("does not automatically resend after a timeout", async () => {
    const { fetch } = captureTransport();
    fetch.mockRejectedValueOnce(new DOMException("timeout", "TimeoutError"));
    await expect(sendEmail(input)).rejects.toMatchObject({ deliveryFailure: "unknown" });
    expect(fetch).toHaveBeenCalledOnce();
  });
});
