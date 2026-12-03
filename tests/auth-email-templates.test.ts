import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { authEmailManifest, authEmailTemplates, renderAuthEmail } from "../scripts/build-auth-email-templates.mjs";
import { buildAuthEmailPatch, securityNotificationRecommendations } from "../scripts/export-auth-email-config.mjs";

const auth = vi.hoisted(() => ({ verifyOtp: vi.fn(), exchangeCodeForSession: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({ auth }) }));
import { GET as confirm } from "@/app/(public)/auth/confirm/route";
import { GET as callback } from "@/app/(public)/auth/callback/route";

const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");
const manifest = authEmailManifest();

describe("deployable Supabase email templates", () => {
  it("exports all 13 templates without changing SMTP, redirects or notification enable flags", () => {
    const payload = buildAuthEmailPatch();
    expect(Object.keys(payload)).toHaveLength(26);
    expect(manifest.templates.filter(template => template.kind === "authentication")).toHaveLength(6);
    expect(manifest.templates.filter(template => template.kind === "security")).toHaveLength(7);
    expect(Object.keys(payload).every(key => /^mailer_(subjects_|templates_)/.test(key))).toBe(true);
    expect(manifest.sender).toEqual({ name: "FaddeBo", email: "info@faddebo.se" });
    expect(Object.keys(securityNotificationRecommendations())).toHaveLength(7);
    expect(Object.keys(securityNotificationRecommendations()).every(key => !(key in payload))).toBe(true);
  });

  it("keeps local notification switches disabled until deployment checks delivery configuration", () => {
    const local = read("supabase/config.toml");
    for (const template of manifest.templates) {
      const section = template.kind === "security"
        ? `auth.email.notification.${template.event}` : `auth.email.template.${template.id}`;
      const block = local.split(`[${section}]`)[1]?.split("\n[")[0];
      expect(block, section).toContain(`subject = ${JSON.stringify(template.subject)}`);
      expect(block, section).toContain(`content_path = "./${template.file}"`);
      if (template.kind === "security") expect(block).toContain("enabled = false");
    }
  });

  it.each(authEmailTemplates)("keeps $id generated, branded, accessible and within its variable contract", template => {
    const html = read(`supabase/templates/${template.id}.html`);
    expect(html).toBe(renderAuthEmail(template));
    expect(Buffer.byteLength(html)).toBeLessThan(30_000);
    expect(html).toContain('<html lang="sv" dir="ltr">');
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain("FaddeBo – ett varumärke inom Östgöta El Teknik AB, org.nr 559350-5620");
    expect(html).toContain('href="mailto:info@faddebo.se"');
    expect(html).not.toMatch(/<script|javascript:|onerror=|noreply@|\{\{\{[^}]/i);
    expect(html.match(/<table(?![^>]*role="presentation")/g)).toBeNull();
    const variables = [...new Set([...html.matchAll(/\{\{\s*\.(\w+)\s*\}\}/g)].map(match => match[1]))];
    expect(variables.sort()).toEqual([...template.variables].sort());
    expect(html.replaceAll("&amp;", "")).not.toMatch(/&(?:type|next)=/);
    expect(buildAuthEmailPatch()[`mailer_templates_${template.id}_content`]).toBe(html);
  });

  it("uses an OTP for reauthentication and keeps it out of the subject", () => {
    const template = manifest.templates.find(template => template.id === "reauthentication")!;
    const html = read(template.file);
    expect(html).toContain("{{ .Token }}");
    expect(html).not.toContain("TokenHash");
    expect(html).not.toContain("/auth/confirm");
    expect(template.subject).not.toContain("Token");
  });

  it("retains one SSR verifier and both inbox instructions for secure email changes", () => {
    const expected = {
      confirmation: ["signup", "/mina-sidor"],
      invite: ["invite", "/aterstall-losenord"],
      recovery: ["recovery", "/aterstall-losenord"],
      magic_link: ["magiclink", "/mina-sidor"],
      email_change: ["email_change", "/mina-sidor/profil"],
    };
    for (const [id, [type, next]] of Object.entries(expected)) {
      const html = read(`supabase/templates/${id}.html`);
      expect(html).toContain(`{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=${type}&amp;next=${next}`);
      expect(html).not.toContain(".ConfirmationURL");
      expect(html).not.toContain(".RedirectTo");
    }
    expect(read("supabase/templates/email_change.html")).toContain("båda länkarna");
  });
});

describe("Supabase secure email-change callback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([["confirm", confirm], ["callback", callback]] as const)("%s preserves the successful first confirmation without inventing a session", async (name, handler) => {
    auth.verifyOtp.mockResolvedValue({ data: { user: null, session: null }, error: null });
    const response = await handler(new NextRequest(`https://www.faddebo.se/auth/${name}?token_hash=test-token&type=email_change&next=/mina-sidor/profil`));
    expect(response.headers.get("location")).toBe("https://www.faddebo.se/auth/adressbyte");
    expect(response.cookies.getAll()).toEqual([]);
    expect(auth.verifyOtp).toHaveBeenCalledExactlyOnceWith({ token_hash: "test-token", type: "email_change" });
  });

  it.each([["confirm", confirm], ["callback", callback]] as const)("%s returns completed email changes to the profile", async (name, handler) => {
    auth.verifyOtp.mockResolvedValue({ data: { user: { id: "verified-account", user_metadata: {} }, session: { access_token: "verified-session" } }, error: null });
    const response = await handler(new NextRequest(`https://www.faddebo.se/auth/${name}?token_hash=test-token&type=email_change&next=/mina-sidor/profil`));
    expect(response.headers.get("location")).toBe("https://www.faddebo.se/mina-sidor/profil");
  });

  it("does not accept expired or rejected email-change tokens as pending", async () => {
    const logger = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      auth.verifyOtp.mockResolvedValue({ data: { user: null, session: null }, error: { code: "otp_expired" } });
      const response = await confirm(new NextRequest("https://www.faddebo.se/auth/confirm?token_hash=test-token&type=email_change"));
      expect(response.headers.get("location")).toBe("https://www.faddebo.se/logga-in?authfel=utgangen_lank");
      expect(logger).toHaveBeenCalled();
      expect(JSON.stringify(logger.mock.calls)).not.toContain("test-token");
    } finally { logger.mockRestore(); }
  });

  it("preserves the saved application destination when the signup template uses Mina sidor", async () => {
    const next = "/annons/test/ansok?ansok=1&fran=bekraftelse#ansokan";
    auth.verifyOtp.mockResolvedValue({ data: { user: { id: "account", user_metadata: { signup_next: next } }, session: { access_token: "session" } }, error: null });
    const response = await confirm(new NextRequest("http://localhost:3000/auth/confirm?token_hash=test-token&type=signup&next=/mina-sidor"));
    expect(response.status).toBe(307);
    const location = response.headers.get("location");
    expect(location).toBe(next);
    expect(new URL(location!, "http://127.0.0.1:3000").origin).toBe("http://127.0.0.1:3000");
  });

  it.each(["//other.example/path", "/annons/..//other.example/path"])("keeps signup continuation on the application origin for %s", async (next) => {
    auth.verifyOtp.mockResolvedValue({ data: { user: { id: "account", user_metadata: { signup_next: next } }, session: { access_token: "session" } }, error: null });
    const response = await confirm(new NextRequest("https://www.faddebo.se/auth/confirm?token_hash=test-token&type=signup"));
    expect(response.headers.get("location")).toBe("/mina-sidor");
  });

  it("keeps the existing signup redirect when Auth confirms email without issuing a session", async () => {
    auth.verifyOtp.mockResolvedValue({ data: { user: { id: "account", user_metadata: {} }, session: null }, error: null });
    const response = await confirm(new NextRequest("https://www.faddebo.se/auth/confirm?token_hash=test-token&type=signup"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://www.faddebo.se/mina-sidor");
  });

  it("keeps the invitation redirect and recovery account cookie", async () => {
    auth.verifyOtp.mockResolvedValue({ data: { user: { id: "verified-invite", user_metadata: {} }, session: { access_token: "session" } }, error: null });
    const response = await confirm(new NextRequest("https://www.faddebo.se/auth/confirm?token_hash=test-token&type=invite"));
    expect(response.headers.get("location")).toBe("https://www.faddebo.se/aterstall-losenord");
    expect(response.cookies.get("faddebo-recovery-account")).toMatchObject({ value: "verified-invite", httpOnly: true });
  });

  it("keeps the recovery account hint tied to the verified user", async () => {
    auth.verifyOtp.mockResolvedValue({ data: { user: { id: "verified-account", user_metadata: {} }, session: { access_token: "session" } }, error: null });
    const response = await confirm(new NextRequest("https://www.faddebo.se/auth/confirm?token_hash=test-token&type=recovery&next=/aterstall-losenord"));
    expect(response.headers.get("location")).toBe("https://www.faddebo.se/aterstall-losenord");
    expect(response.cookies.get("faddebo-recovery-account")).toMatchObject({ value: "verified-account", httpOnly: true, secure: true, sameSite: "lax" });
  });

  it("rejects an unsupported token type without contacting Auth", async () => {
    const response = await confirm(new NextRequest("https://www.faddebo.se/auth/confirm?token_hash=test-token&type=reauthentication"));
    expect(response.headers.get("location")).toContain("authfel=ogiltig_lank");
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });
});
