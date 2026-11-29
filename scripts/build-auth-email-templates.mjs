import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const paragraphStyle = "margin:0 0 18px;font-size:16px;line-height:1.65;color:#37463b";
const detailStyle = "margin:0 0 18px;padding:16px;background:#f6f4ed;border:1px solid #e5e4d9;border-radius:8px;font-size:15px;line-height:1.65;color:#37463b;overflow-wrap:anywhere";
const securityHelp = "Om du inte gjorde ändringen: återställ ditt lösenord och kontakta oss på info@faddebo.se. Dela aldrig lösenord eller säkerhetskoder via mejl.";

function verificationLink(type, next) {
  return `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=${type}&amp;next=${next}`;
}

/** Static editorial source. Supabase, not this script, escapes Go variables. */
export const authEmailTemplates = [
  {
    id: "confirmation", kind: "authentication", subject: "Bekräfta ditt FaddeBo-konto",
    preview: "Bekräfta din mejladress och kom igång med Mina sidor.",
    title: "Välkommen till FaddeBo",
    paragraphs: ["Tack för att du har skapat ett konto. Bekräfta din mejladress för att komma igång med Mina sidor.", "På Mina sidor kan du följa dina bostadsansökningar. När du är hyresgäst hittar du även information om ditt boende där."],
    action: { label: "Bekräfta mejladressen", href: verificationLink("signup", "/mina-sidor") },
    note: "Länken är personlig och kan bara användas en gång. Om du inte har skapat kontot kan du bortse från mejlet.",
    variables: ["SiteURL", "TokenHash"],
  },
  {
    id: "invite", kind: "authentication", subject: "Du är inbjuden till FaddeBo",
    preview: "Aktivera ditt konto och välj ett eget lösenord.",
    title: "Du är inbjuden till FaddeBo",
    paragraphs: ["Du har fått en inbjudan till FaddeBo. Bekräfta din mejladress och välj ett eget lösenord för att aktivera kontot.", "När du loggar in får du tillgång till den arbetsyta och de funktioner som gäller för ditt konto."],
    action: { label: "Aktivera mitt konto", href: verificationLink("invite", "/aterstall-losenord") },
    note: "Inbjudan är personlig och länken kan bara användas en gång. Kontakta info@faddebo.se om du inte känner igen inbjudan.",
    variables: ["SiteURL", "TokenHash"],
  },
  {
    id: "recovery", kind: "authentication", subject: "Återställ ditt lösenord hos FaddeBo",
    preview: "Välj ett nytt lösenord med din personliga återställningslänk.",
    title: "Välj ett nytt lösenord",
    paragraphs: ["Vi har fått en begäran om att återställa lösenordet för ditt FaddeBo-konto. Använd knappen nedan för att välja ett nytt lösenord."],
    action: { label: "Återställ lösenordet", href: verificationLink("recovery", "/aterstall-losenord") },
    note: "Länken är personlig och kan bara användas en gång. Om du inte begärde återställningen kan du bortse från mejlet. Ditt lösenord ändras först när du själv väljer ett nytt.",
    variables: ["SiteURL", "TokenHash"],
  },
  {
    id: "magic_link", kind: "authentication", subject: "Din inloggningslänk till FaddeBo",
    preview: "Använd din personliga länk för att logga in på FaddeBo.",
    title: "Logga in på FaddeBo",
    paragraphs: ["Här är inloggningslänken du har begärt. Använd knappen för att öppna Mina sidor."],
    action: { label: "Logga in på FaddeBo", href: verificationLink("magiclink", "/mina-sidor") },
    note: "Länken ger tillgång till ditt konto och kan bara användas en gång. Vidarebefordra inte mejlet. Om du inte försökte logga in kan du bortse från det.",
    variables: ["SiteURL", "TokenHash"],
  },
  {
    id: "email_change", kind: "authentication", subject: "Bekräfta ändringen av din mejladress hos FaddeBo",
    preview: "Bekräfta adressbytet. Du kan behöva öppna länkarna i båda inkorgarna.",
    title: "Bekräfta din nya mejladress",
    paragraphs: ["Vi har fått en begäran om att ändra mejladressen för ditt FaddeBo-konto."],
    detail: "Ny mejladress: <strong>{{ .NewEmail }}</strong>",
    action: { label: "Bekräfta adressbytet", href: verificationLink("email_change", "/mina-sidor/profil") },
    note: "Om du har fått ett bekräftelsemejl till både den nuvarande och den nya adressen behöver du öppna båda länkarna. Den nuvarande adressen gäller tills bytet är klart. Om du inte begärde ändringen ska du inte bekräfta den. Kontakta info@faddebo.se.",
    variables: ["SiteURL", "TokenHash", "NewEmail"],
  },
  {
    id: "reauthentication", kind: "authentication", subject: "Din säkerhetskod för FaddeBo",
    preview: "Ange koden i FaddeBo för att bekräfta att det är du.",
    title: "Bekräfta att det är du",
    paragraphs: ["Ange koden nedan i den FaddeBo-vy där du begärde den. Koden används för att bekräfta en känslig ändring på ditt konto."],
    code: "{{ .Token }}",
    note: "Koden är personlig och kan bara användas en gång. Dela den inte med någon. Om du inte begärde koden kan du bortse från mejlet.",
    variables: ["SiteURL", "Token"],
  },
  {
    id: "password_changed_notification", kind: "security", event: "password_changed",
    subject: "Ditt lösenord hos FaddeBo har ändrats", preview: "Information om en ändring på ditt FaddeBo-konto.",
    title: "Ditt lösenord har ändrats",
    paragraphs: ["Lösenordet för ditt FaddeBo-konto har ändrats. Om du själv gjorde ändringen behöver du inte göra något mer."],
    action: { label: "Återställ lösenordet", href: "{{ .SiteURL }}/glomt-losenord" }, note: securityHelp,
    variables: ["SiteURL"],
  },
  {
    id: "email_changed_notification", kind: "security", event: "email_changed",
    subject: "Din mejladress hos FaddeBo har ändrats", preview: "Adressbytet för ditt FaddeBo-konto är klart.",
    title: "Din mejladress har ändrats",
    paragraphs: ["Mejladressen för ditt FaddeBo-konto har ändrats. Använd den nya adressen nästa gång du loggar in."],
    detail: "Tidigare mejladress: <strong>{{ .OldEmail }}</strong><br />Ny mejladress: <strong>{{ .Email }}</strong>",
    action: { label: "Öppna Mina sidor", href: "{{ .SiteURL }}/mina-sidor/profil" }, note: securityHelp,
    variables: ["SiteURL", "OldEmail", "Email"],
  },
  {
    id: "phone_changed_notification", kind: "security", event: "phone_changed",
    subject: "Ditt telefonnummer hos FaddeBo har ändrats", preview: "Information om en ändring på ditt FaddeBo-konto.",
    title: "Ditt telefonnummer har ändrats",
    paragraphs: ["Telefonnumret som är kopplat till ditt FaddeBo-konto har ändrats. Om du själv gjorde ändringen behöver du inte göra något mer."],
    detail: "Tidigare nummer: <strong>{{ .OldPhone }}</strong><br />Nytt nummer: <strong>{{ .Phone }}</strong>",
    action: { label: "Öppna Mina sidor", href: "{{ .SiteURL }}/mina-sidor/profil" }, note: securityHelp,
    variables: ["SiteURL", "OldPhone", "Phone"],
  },
  {
    id: "identity_linked_notification", kind: "security", event: "identity_linked",
    subject: "En inloggningsmetod har lagts till i FaddeBo", preview: "Kontrollera att du känner igen den nya inloggningsmetoden.",
    title: "En inloggningsmetod har lagts till",
    paragraphs: ["En ny inloggningsmetod har kopplats till ditt FaddeBo-konto."],
    detail: "Inloggningsmetod: <strong>{{ .Provider }}</strong>",
    action: { label: "Öppna Mina sidor", href: "{{ .SiteURL }}/mina-sidor/profil" }, note: securityHelp,
    variables: ["SiteURL", "Provider"],
  },
  {
    id: "identity_unlinked_notification", kind: "security", event: "identity_unlinked",
    subject: "En inloggningsmetod har tagits bort i FaddeBo", preview: "Kontrollera att du känner igen ändringen av din inloggning.",
    title: "En inloggningsmetod har tagits bort",
    paragraphs: ["En inloggningsmetod har kopplats bort från ditt FaddeBo-konto. Den kan inte längre användas för att logga in."],
    detail: "Borttagen inloggningsmetod: <strong>{{ .Provider }}</strong>",
    action: { label: "Öppna Mina sidor", href: "{{ .SiteURL }}/mina-sidor/profil" }, note: securityHelp,
    variables: ["SiteURL", "Provider"],
  },
  {
    id: "mfa_factor_enrolled_notification", kind: "security", event: "mfa_factor_enrolled",
    subject: "En verifieringsmetod har lagts till i FaddeBo", preview: "Kontrollera att du känner igen den nya verifieringsmetoden.",
    title: "En verifieringsmetod har lagts till",
    paragraphs: ["En ny metod för extra verifiering vid inloggning har lagts till på ditt FaddeBo-konto."],
    detail: "Verifieringsmetod: <strong>{{ .FactorType }}</strong>",
    action: { label: "Öppna Mina sidor", href: "{{ .SiteURL }}/mina-sidor/profil" }, note: securityHelp,
    variables: ["SiteURL", "FactorType"],
  },
  {
    id: "mfa_factor_unenrolled_notification", kind: "security", event: "mfa_factor_unenrolled",
    subject: "En verifieringsmetod har tagits bort i FaddeBo", preview: "Kontrollera att du känner igen ändringen av kontots säkerhet.",
    title: "En verifieringsmetod har tagits bort",
    paragraphs: ["En metod för extra verifiering vid inloggning har tagits bort från ditt FaddeBo-konto."],
    detail: "Borttagen verifieringsmetod: <strong>{{ .FactorType }}</strong>",
    action: { label: "Öppna Mina sidor", href: "{{ .SiteURL }}/mina-sidor/profil" }, note: securityHelp,
    variables: ["SiteURL", "FactorType"],
  },
];

export function renderAuthEmail(template) {
  const button = template.action ? `
                <table role="presentation" cellspacing="0" cellpadding="0" style="margin:26px 0"><tr><td bgcolor="#205541" style="background:#205541;border-radius:8px;text-align:center">
                  <a data-email-action="primary" href="${template.action.href}" style="display:inline-block;box-sizing:border-box;padding:15px 24px;border:1px solid #205541;border-radius:8px;font-size:16px;line-height:1.4;font-weight:bold;text-decoration:none;color:#ffffff">${template.action.label}</a>
                </td></tr></table>` : "";
  const fallback = template.action && template.kind === "authentication" ? `
                <p style="margin:22px 0 0;font-size:13px;line-height:1.6;color:#566359">Fungerar inte knappen? Kopiera hela länken till webbläsaren:<br /><a data-email-action="fallback" href="${template.action.href}" style="color:#205541;word-break:break-all;overflow-wrap:anywhere">${template.action.href}</a></p>` : "";
  return `<!doctype html>
<html lang="sv" dir="ltr">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${template.subject}</title>
  </head>
  <body style="margin:0;padding:0;background:#f6f4ed;font-family:Arial,Helvetica,sans-serif;color:#153d20">
    <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#f6f4ed">${template.preview}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f6f4ed"><tr><td align="center" style="padding:28px 12px">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border:1px solid #dedfd4;border-top:5px solid #153d20;border-radius:12px">
        <tr><td style="padding:24px 24px 20px;border-bottom:1px solid #ecece3">
          <table role="presentation" cellspacing="0" cellpadding="0"><tr>
            <td width="64" style="padding-right:14px;vertical-align:middle"><a href="{{ .SiteURL }}" style="text-decoration:none"><img src="{{ .SiteURL }}/brand/faddebo-mark.png" width="56" height="56" alt="FaddeBo – till startsidan" style="display:block;border:0;background:#ffffff;border-radius:50%" /></a></td>
            <td style="vertical-align:middle"><p style="margin:0;font-family:Georgia,Times,serif;font-size:28px;line-height:1.2;font-weight:bold;color:#153d20">FaddeBo</p><p style="margin:5px 0 0;font-size:13px;line-height:1.5;color:#566359">Boende nära dig</p></td>
          </tr></table>
        </td></tr>
        <tr><td style="padding:28px 24px">
          <h1 style="margin:0 0 18px;font-family:Georgia,Times,serif;font-size:27px;line-height:1.3;font-weight:normal;color:#153d20">${template.title}</h1>
          ${template.paragraphs.map(text => `<p style="${paragraphStyle}">${text}</p>`).join("\n          ")}
          ${template.detail ? `<p style="${detailStyle}">${template.detail}</p>` : ""}
          ${template.code ? `<p aria-label="Säkerhetskod" style="margin:24px 0;padding:18px 12px;background:#f6f4ed;border:1px solid #dedfd4;border-radius:8px;font-family:Consolas,monospace;font-size:30px;line-height:1.5;font-weight:bold;letter-spacing:4px;text-align:center;color:#153d20">${template.code}</p>` : ""}
          ${button}
          <p style="margin:20px 0 0;font-size:14px;line-height:1.65;color:#566359">${template.note}</p>
          ${fallback}
        </td></tr>
        <tr><td style="padding:20px 24px;background:#faf9f5;border-top:1px solid #e5e4d9;border-radius:0 0 12px 12px;font-size:12px;line-height:1.7;color:#566359">
          <p style="margin:0 0 8px">Behöver du hjälp? <a href="mailto:info@faddebo.se" style="color:#205541;text-decoration:underline">info@faddebo.se</a></p>
          <p style="margin:0">FaddeBo – ett varumärke inom Östgöta El Teknik AB, org.nr 559350-5620<br />Vadstenagatan 5A, 596 33, Skänninge</p>
          <p style="margin:8px 0 0"><a href="{{ .SiteURL }}/integritetspolicy" style="color:#205541;text-decoration:underline">Så behandlar vi dina personuppgifter</a></p>
        </td></tr>
      </table>
    </td></tr></table>
  </body>
</html>
`.replace(/[ \t]+$/gm, "");
}

export function authEmailManifest() {
  return {
    schemaVersion: 1,
    sender: { name: "FaddeBo", email: "info@faddebo.se" },
    templates: authEmailTemplates.map(({ id, kind, event, subject, variables }) => ({
      id, kind, ...(event ? { event } : {}), subject,
      file: `supabase/templates/${id}.html`, variables,
    })),
    // Deployment must verify SMTP and support routing before enabling these.
    recommendedSecurityNotifications: Object.fromEntries(authEmailTemplates.filter(t => t.kind === "security").map(t => [`mailer_notifications_${t.event}_enabled`, true])),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !["--write", "--check"].includes(args[0])) {
    console.error("Usage: node scripts/build-auth-email-templates.mjs --write|--check");
    process.exitCode = 1;
  } else {
    const outputs = authEmailTemplates.map(t => [`supabase/templates/${t.id}.html`, renderAuthEmail(t)]);
    outputs.push(["supabase/templates/manifest.json", JSON.stringify(authEmailManifest(), null, 2) + "\n"]);
    for (const [file, content] of outputs) {
      const path = resolve(projectRoot, file);
      if (args[0] === "--write") writeFileSync(path, content);
      else if (readFileSync(path, "utf8") !== content) throw new Error(`Generated email is out of date: ${file}`);
    }
    console.log(`${args[0] === "--write" ? "Wrote" : "Verified"} ${authEmailTemplates.length} Supabase email templates and manifest.`);
  }
}
