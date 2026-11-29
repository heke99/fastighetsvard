import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));

/** Exports a template-only Management API PATCH. Never changes live config. */
export function buildAuthEmailPatch() {
  const manifest = JSON.parse(readFileSync(resolve(projectRoot, "supabase/templates/manifest.json"), "utf8"));
  return Object.fromEntries(manifest.templates.flatMap(template => [
    [`mailer_subjects_${template.id}`, template.subject],
    [`mailer_templates_${template.id}_content`, readFileSync(resolve(projectRoot, template.file), "utf8")],
  ]));
}

export function securityNotificationRecommendations() {
  return JSON.parse(readFileSync(resolve(projectRoot, "supabase/templates/manifest.json"), "utf8")).recommendedSecurityNotifications;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const recommendationsOnly = args[0] === "--security-recommendations";
  if (recommendationsOnly) args.shift();
  if (args.length && (args.length !== 2 || args[0] !== "--output" || !args[1])) {
    console.error("Usage: node scripts/export-auth-email-config.mjs [--security-recommendations] [--output path.json]");
    process.exitCode = 1;
  } else {
    const payload = recommendationsOnly ? securityNotificationRecommendations() : buildAuthEmailPatch();
    const json = JSON.stringify(payload, null, 2) + "\n";
    if (args[0] === "--output") {
      writeFileSync(resolve(args[1]), json);
      console.log(`Exported ${Object.keys(payload).length} fields to ${args[1]}. No live configuration changed.`);
    } else process.stdout.write(json);
  }
}
