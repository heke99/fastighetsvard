import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildAuthEmailPatch } from "./export-auth-email-config.mjs";

export const FADDEBO_PROJECT_REF = "dmigdfbvudzexvdnbvrj";
const endpoint = `https://api.supabase.com/v1/projects/${FADDEBO_PROJECT_REF}/config/auth`;

/** Only public operational details; never return SMTP credentials or API tokens. */
function describeConfiguration(config) {
  return {
    siteUrl: config.site_url,
    senderEmail: config.smtp_admin_email || null,
    senderName: config.smtp_sender_name || null,
    smtpHost: config.smtp_host || null,
    smtpPort: config.smtp_port || null,
    emailHookEnabled: config.hook_send_email_enabled === true,
    confirmationRequired: config.mailer_autoconfirm === false,
    secureEmailChange: config.mailer_secure_email_change_enabled === true,
    emailRateLimit: config.rate_limit_email_sent ?? null,
  };
}

/** Template-only deployment. SMTP, sender, redirects and security policy stay separate. */
export async function syncAuthEmailTemplates({ token, apply = false, fetchImpl = fetch } = {}) {
  if (!token?.trim()) throw new Error("SUPABASE_ACCESS_TOKEN saknas. Använd en lokal miljövariabel, aldrig ett token i kommandoraden eller chatten.");
  const headers = { Authorization: `Bearer ${token.trim()}`, "Content-Type": "application/json" };
  async function request(method, body) {
    const response = await fetchImpl(endpoint, {
      method, headers, signal: AbortSignal.timeout(30_000),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw new Error(`Supabase Auth-konfiguration: HTTP ${response.status}. Ingen hemlig leverantörsrespons loggas.`);
    return response.json();
  }

  const before = await request("GET");
  const desired = buildAuthEmailPatch();
  const changed = Object.keys(desired).filter(key => before[key] !== desired[key]);
  const report = {
    projectRef: FADDEBO_PROJECT_REF,
    mode: apply ? "apply" : "check",
    templateCount: Object.keys(desired).length / 2,
    differentFields: changed,
    configuration: describeConfiguration(before),
    verified: changed.length === 0,
  };
  if (!apply || changed.length === 0) return report;

  let site;
  try { site = new URL(before.site_url); } catch { throw new Error("Supabase Site URL saknas eller är ogiltig. Kontrollera rätt FaddeBo-projekt innan mallarna aktiveras."); }
  if (site.protocol !== "https:" || !["faddebo.se", "www.faddebo.se"].includes(site.hostname)
    || site.username || site.password || site.port || !["", "/"].includes(site.pathname)
    || site.search || site.hash) {
    throw new Error("Supabase Site URL är inte FaddeBos produktionsadress. Korrigera URL-konfigurationen före malluppdateringen.");
  }
  if (before.hook_send_email_enabled) {
    throw new Error("En Send Email Hook är aktiverad. Kontrollera hookens mallar innan Supabase SMTP-mallarna ändras.");
  }

  const backupDirectory = await mkdtemp(join(tmpdir(), "faddebo-auth-email-"));
  const backupPath = join(backupDirectory, "previous-templates.json");
  const backup = Object.fromEntries(Object.keys(desired).filter(key => before[key] !== undefined)
    .map(key => [key, before[key]]));
  await writeFile(backupPath, JSON.stringify(backup, null, 2) + "\n", { mode: 0o600 });
  // Never PATCH a complete GET response: it can contain secrets and policy settings.
  let after;
  try {
    await request("PATCH", desired);
    after = await request("GET");
    const mismatches = Object.keys(desired).filter(key => after[key] !== desired[key]);
    if (mismatches.length) throw new Error(`${mismatches.length} mallfält avviker efter sparning.`);
  } catch {
    throw Object.assign(new Error(
      `Resultatet i Supabase kunde inte verifieras; ändringen kan redan ha sparats. Kör --check före ett nytt försök. Säkerhetskopia: ${backupPath}`
    ), { code: "auth_email_apply_unverified", backupPath });
  }
  return { ...report, configuration: describeConfiguration(after), verified: true, updatedFields: changed.length, backupPath };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && !["--check", "--apply"].includes(args[0]))) {
    console.error("Usage: node scripts/sync-auth-email-config.mjs [--check|--apply]");
    process.exitCode = 1;
  } else {
    try {
      const report = await syncAuthEmailTemplates({ token: process.env.SUPABASE_ACCESS_TOKEN, apply: args[0] === "--apply" });
      console.log(JSON.stringify(report, null, 2));
      if (!report.verified) process.exitCode = 2;
    } catch (error) {
      console.error(error instanceof Error ? error.message : "Synkroniseringen misslyckades.");
      process.exitCode = 1;
    }
  }
}
