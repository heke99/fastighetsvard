import { getBranding } from "@/lib/branding";

/** Rendered locally so an outbox can freeze the exact body before delivery. */
export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

type LinkVariables = { actionUrl: string };
type MaintenanceVariables = LinkVariables & {
  requestNumber: string;
  title: string;
  category: string;
  location?: string;
  reporterName?: string;
};

export interface EmailTemplateVariables {
  "tenant-invitation": LinkVariables;
  "staff-account": LinkVariables & { roleName: string };
  "password-reset": LinkVariables;
  "signing-code": { code: string };
  "guest-maintenance-received": {reference:string};
  "guest-maintenance-reply": { reference: string; body: string };
  "guest-maintenance-status": {reference:string;statusLabel:string;scheduleChange?:string};
  "interest-received": {reference:string};
  "interest-internal": LinkVariables & {reference:string};
  "maintenance-received": MaintenanceVariables;
  "maintenance-internal": MaintenanceVariables & {
    description: string;
    isEmergency: boolean;
    reporterEmail?: string | null;
    reporterPhone?: string | null;
  };
  "maintenance-status": LinkVariables & { requestNumber: string; statusLabel: string; scheduleChange?: string };
  "application-received": LinkVariables;
  "application-status": LinkVariables;
  "application-supplement": LinkVariables;
  "offer-sent": LinkVariables;
  "viewing-booked": LinkVariables;
  "viewing-waitlisted": LinkVariables;
  "viewing-cancelled": LinkVariables;
  "viewing-updated": LinkVariables;
  "viewing-waitlist-promoted": LinkVariables;
  "message-received": LinkVariables;
  "notification-received": LinkVariables;
  "contract-ready": LinkVariables;
  "contract-signed": LinkVariables;
  "invoice-available": LinkVariables;
  "maintenance-reply": LinkVariables;
}

export type EmailTemplateId = keyof EmailTemplateVariables;
export type EmailTemplatePreview = {
  [K in EmailTemplateId]: { id: K; label: string; variables: EmailTemplateVariables[K] }
}[EmailTemplateId];

type EmailContent = {
  subject: string;
  heading: string;
  preview: string;
  paragraphs: string[];
  action?: { url: string; label: string };
  details?: Array<{ label: string; value: string; emphasize?: boolean }>;
  code?: string;
  note?: string;
};

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}

function htmlText(value: string): string {
  return escapeHtml(value).replaceAll("\n", "<br />");
}

export function cleanEmailSubject(value: string): string {
  return value.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
}

function checkedActionUrl(value: string): string {
  const url = new URL(value);
  const localHttp = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !localHttp) || url.username || url.password || /[\r\n]/.test(value)) {
    throw new Error("E-postens länk måste vara en giltig och säker webbadress.");
  }
  return url.href;
}

/** A table layout, inline styles and real text work without images or web fonts. */
function renderLayout(content: EmailContent): RenderedEmail {
  const brand = getBranding();
  const actionUrl = content.action ? checkedActionUrl(content.action.url) : null;
  const details = content.details?.filter(({ value }) => value.trim().length > 0) ?? [];
  const paragraphs = content.paragraphs.map((paragraph) =>
    `<p style="margin-top:0;margin-right:0;margin-bottom:18px;margin-left:0;font-size:16px;line-height:1.65;color:#292f28">${htmlText(paragraph)}</p>`
  ).join("");
  const detailsHtml = details.length ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:6px;margin-right:0;margin-bottom:24px;margin-left:0;border-width:1px;border-style:solid;border-color:#d9e2d8;border-radius:10px;background-color:#f5f7f2"><tr><td style="padding-top:18px;padding-right:20px;padding-bottom:18px;padding-left:20px">${details.map(({ label, value, emphasize }) => `<p style="margin-top:0;margin-right:0;margin-bottom:10px;margin-left:0;font-size:15px;line-height:1.55;color:#292f28"><strong>${escapeHtml(label)}</strong><br />${emphasize ? `<strong>${htmlText(value)}</strong>` : htmlText(value)}</p>`).join("")}</td></tr></table>` : "";
  const codeHtml = content.code ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:8px;margin-right:0;margin-bottom:24px;margin-left:0;background-color:#f2f5ed;border-width:1px;border-style:solid;border-color:#d9e2d8;border-radius:10px"><tr><td align="center" style="padding-top:22px;padding-right:12px;padding-bottom:22px;padding-left:12px"><p style="margin-top:0;margin-right:0;margin-bottom:8px;margin-left:0;color:#3d4b3d;font-size:13px">Din engångskod</p><p style="margin-top:0;margin-right:0;margin-bottom:0;margin-left:0;color:#153d20;font-family:Arial,sans-serif;font-size:34px;font-weight:700;letter-spacing:7px">${escapeHtml(content.code)}</p></td></tr></table>` : "";
  const actionHtml = actionUrl && content.action ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin-top:6px;margin-right:0;margin-bottom:22px;margin-left:0"><tr><td align="center" bgcolor="#205541" style="border-radius:8px;mso-padding-alt:15px 22px"><a href="${escapeHtml(actionUrl)}" style="display:inline-block;box-sizing:border-box;padding-top:15px;padding-right:22px;padding-bottom:15px;padding-left:22px;border-width:1px;border-style:solid;border-color:#205541;border-radius:8px;background-color:#205541;color:#ffffff;font-size:16px;line-height:1.4;font-weight:700;text-decoration:none">${escapeHtml(content.action.label)}</a></td></tr></table><p style="margin-top:0;margin-right:0;margin-bottom:20px;margin-left:0;color:#50594f;font-size:12px;line-height:1.6;overflow-wrap:anywhere;word-break:break-word">Om knappen inte fungerar kan du kopiera länken till webbläsaren:<br /><a href="${escapeHtml(actionUrl)}" style="color:#205541;text-decoration:underline">${escapeHtml(actionUrl)}</a></p>` : "";
  const noteHtml = content.note ? `<p style="margin-top:0;margin-right:0;margin-bottom:4px;margin-left:0;padding-top:16px;border-top-width:1px;border-top-style:solid;border-top-color:#e2e6df;color:#50594f;font-size:13px;line-height:1.6">${htmlText(content.note)}</p>` : "";
  const subject = cleanEmailSubject(content.subject);
  const html = `<!doctype html>
<html lang="sv" dir="ltr"><head><meta charset="utf-8" /><meta http-equiv="X-UA-Compatible" content="IE=edge" /><meta name="viewport" content="width=device-width,initial-scale=1" /><meta name="color-scheme" content="light" /><title>${escapeHtml(subject)}</title></head>
<body style="margin-top:0;margin-right:0;margin-bottom:0;margin-left:0;padding-top:0;padding-right:0;padding-bottom:0;padding-left:0;background-color:#f4f3ee;font-family:Arial,Helvetica,sans-serif;color:#292f28;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%">
<div style="display:none;font-size:1px;line-height:1px;color:#f4f3ee;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${escapeHtml(content.preview)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#f4f3ee"><tr><td align="center" style="padding-top:28px;padding-right:12px;padding-bottom:28px;padding-left:12px">
<!--[if mso]><table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;border-width:1px;border-style:solid;border-color:#dfe3d9;border-radius:16px;background-color:#ffffff;overflow:hidden">
<tr><td bgcolor="#153d20" style="padding-top:26px;padding-right:28px;padding-bottom:26px;padding-left:28px;background-color:#153d20"><p style="margin-top:0;margin-right:0;margin-bottom:0;margin-left:0;color:#ffffff;font-family:Georgia,'Times New Roman',serif;font-size:27px;line-height:1.2;letter-spacing:4px">FADDEBO</p><p style="margin-top:8px;margin-right:0;margin-bottom:0;margin-left:0;color:#e6eedf;font-size:13px;line-height:1.4">${escapeHtml(brand.tagline)}</p></td></tr>
<tr><td style="padding-top:30px;padding-right:28px;padding-bottom:28px;padding-left:28px"><h1 style="margin-top:0;margin-right:0;margin-bottom:22px;margin-left:0;color:#153d20;font-family:Georgia,'Times New Roman',serif;font-size:28px;line-height:1.25;font-weight:400">${escapeHtml(content.heading)}</h1>${paragraphs}${detailsHtml}${codeHtml}${actionHtml}${noteHtml}</td></tr>
<tr><td style="padding-top:20px;padding-right:28px;padding-bottom:20px;padding-left:28px;border-top-width:1px;border-top-style:solid;border-top-color:#e2e6df;background-color:#fafbf8"><p style="margin-top:0;margin-right:0;margin-bottom:12px;margin-left:0;color:#50594f;font-size:13px;line-height:1.6">Frågor? Kontakta oss på <a href="mailto:${escapeHtml(brand.supportEmail)}" style="color:#205541;text-decoration:underline">${escapeHtml(brand.supportEmail)}</a>.</p><p style="margin-top:0;margin-right:0;margin-bottom:0;margin-left:0;color:#596153;font-size:11px;line-height:1.6">${escapeHtml(brand.legalDisplayName)}<br />${escapeHtml(brand.postalAddress)}</p></td></tr>
</table><!--[if mso]></td></tr></table><![endif]-->
<p style="max-width:560px;margin-top:16px;margin-right:0;margin-bottom:0;margin-left:0;color:#596153;font-size:11px;line-height:1.6">Det här är ett automatiskt meddelande från ${escapeHtml(brand.brandName)}.</p>
</td></tr></table></body></html>`;
  const text = [
    `${brand.brandName} · ${brand.tagline}`,
    content.heading,
    ...content.paragraphs,
    ...details.map(({ label, value }) => `${label}: ${value}`),
    content.code ? `Din engångskod: ${content.code}` : null,
    actionUrl && content.action ? `${content.action.label}: ${actionUrl}` : null,
    content.note,
    `Frågor? Kontakta oss på ${brand.supportEmail}.`,
    brand.legalDisplayName,
    brand.postalAddress,
    `Det här är ett automatiskt meddelande från ${brand.brandName}.`,
  ].filter(Boolean).join("\n\n");
  return { subject, html, text };
}

const notificationCopy = {
  "application-received": { subject: "Din ansökan är mottagen", heading: "Tack för din ansökan", preview: "Följ din ansökan på Mina sidor.", paragraph: "Vi har tagit emot din ansökan. Du kan följa den och se eventuella uppdateringar på Mina sidor.", action: "Se din ansökan" },
  "application-status": { subject: "Din ansökan har uppdaterats", heading: "En uppdatering om din ansökan", preview: "Logga in för att se aktuell status och nästa steg.", paragraph: "Det finns en uppdatering om din ansökan. Logga in på Mina sidor för att se vad som har ändrats och om du behöver göra något.", action: "Se uppdateringen" },
  "application-supplement": { subject: "Din ansökan behöver kompletteras", heading: "Vi behöver mer information", preview: "Se vad du behöver komplettera på Mina sidor.", paragraph: "Vi behöver en komplettering för att kunna gå vidare med din ansökan. På Mina sidor ser du vilken information som behövs och hur du lämnar den.", action: "Komplettera din ansökan" },
  "offer-sent": { subject: "Du har fått ett erbjudande", heading: "Ett erbjudande väntar på dig", preview: "Läs erbjudandet och se svarstiden på Mina sidor.", paragraph: "Du har fått ett erbjudande via FaddeBo. Logga in för att läsa villkoren, se sista svarsdag och lämna ditt svar.", action: "Se ditt erbjudande" },
  "viewing-booked": { subject: "Din visning är bokad", heading: "Du är anmäld till visningen", preview: "Se tid, plats och bokningsinformation på Mina sidor.", paragraph: "Din plats på visningen är bokad. Du hittar tid, plats och information om bokningen på Mina sidor. Där kan du även se vilka alternativ som finns om du får förhinder.", action: "Se din visning" },
  "viewing-waitlisted": { subject: "Du står på väntelistan till visningen", heading: "Du är registrerad på väntelistan", preview: "Följ din anmälan och se aktuell status på Mina sidor.", paragraph: "Du har registrerats på väntelistan till visningen. Du har ännu ingen bokad plats. Se aktuell status för din anmälan på Mina sidor.", action: "Se din visningsanmälan" },
  "viewing-cancelled": { subject: "Din visningsbokning är avbokad", heading: "Visningsbokningen är avbokad", preview: "Se aktuell information om dina visningar på Mina sidor.", paragraph: "Din bokning till visningen har avbokats. På Mina sidor ser du aktuell status och information om dina visningar.", action: "Se dina visningar" },
  "viewing-updated": { subject: "Din visning har uppdaterats", heading: "Ny information om din visning", preview: "Kontrollera de aktuella uppgifterna på Mina sidor.", paragraph: "Uppgifterna om din visning har ändrats. Öppna Mina sidor för att se aktuell tid, plats och status innan du åker till visningen.", action: "Se uppdaterad visning" },
  "viewing-waitlist-promoted": { subject: "Du har fått en plats på visningen", heading: "En visningsplats är din", preview: "Du har flyttats från väntelistan till en bokad plats.", paragraph: "Du har fått en plats på visningen efter att ha stått på väntelistan. Logga in på Mina sidor för att se tid, plats och bokningsinformation.", action: "Se din visningsplats" },
  "message-received": { subject: "Du har fått ett nytt meddelande", heading: "Ett nytt meddelande väntar", preview: "Läs meddelandet på Mina sidor.", paragraph: "Du har fått ett nytt meddelande i FaddeBo. Logga in på Mina sidor för att läsa det.", action: "Läs ditt meddelande" },
  "notification-received": { subject: "Det finns en uppdatering i FaddeBo", heading: "En uppdatering på Mina sidor", preview: "Logga in för att se den aktuella informationen.", paragraph: "Det finns en uppdatering på Mina sidor. Logga in för att se aktuell information och om du behöver göra något.", action: "Se aktuell information" },
  "contract-ready": { subject: "Ett avtal väntar på din signering", heading: "Ditt avtal är redo att läsas", preview: "Läs avtalet och följ signeringsstegen på Mina sidor.", paragraph: "Ett avtal har skickats till dig för signering. Logga in, läs avtalet och tillhörande underlag och följ sedan instruktionerna för signering.", action: "Öppna ditt avtal" },
  "contract-signed": { subject: "Din signering är registrerad", heading: "Vi har registrerat din signering", preview: "Se avtalets aktuella status och underlag på Mina sidor.", paragraph: "Din signering har registrerats. På Mina sidor ser du avtalets aktuella status, om fler personer behöver signera och vilka underlag som finns tillgängliga.", action: "Se ditt avtal" },
  "invoice-available": { subject: "En ny faktura finns på Mina sidor", heading: "Din faktura finns att läsa", preview: "Se faktura, förfallodatum och betalningsuppgifter i portalen.", paragraph: "En ny faktura finns tillgänglig på Mina sidor. Logga in för att se belopp, förfallodatum och betalningsuppgifter.", action: "Se din faktura" },
  "maintenance-reply": { subject: "Du har fått svar på din felanmälan", heading: "Ett nytt svar i ditt ärende", preview: "Läs svaret och komplettera vid behov på Mina sidor.", paragraph: "Det finns ett nytt svar på din felanmälan. Logga in för att läsa svaret, följa ärendet och lämna mer information om det behövs.", action: "Läs svaret på din felanmälan" },
} as const;

/** Typed template selection; callers supply URLs only after authorization. */
export function renderFaddeboEmail<K extends EmailTemplateId>(id: K, variables: EmailTemplateVariables[K]): RenderedEmail {
  const brand = getBranding();
  if (Object.prototype.hasOwnProperty.call(notificationCopy, id)) {
    const copy = notificationCopy[id as keyof typeof notificationCopy];
    return renderLayout({ subject: `${copy.subject} · ${brand.brandName}`, heading: copy.heading, preview: copy.preview,
      paragraphs: ["Hej!", copy.paragraph], action: { url: (variables as LinkVariables).actionUrl, label: copy.action },
      note: "Av hänsyn till din integritet visas detaljerna när du har loggat in." });
  }
  switch (id) {
    case "tenant-invitation": {
      const { actionUrl } = variables as LinkVariables;
      return renderLayout({ subject: `Aktivera Mina sidor hos ${brand.brandName}`, heading: "Välkommen till Mina sidor", preview: "Aktivera ditt konto och få tillgång till din boendeportal.",
        paragraphs: ["Hej!", `Du har blivit inbjuden till ${brand.portalName} hos ${brand.brandName}. Aktivera ditt konto för att komma igång.`], action: { url: actionUrl, label: "Aktivera ditt konto" },
        note: "Inbjudningslänken gäller i 14 dagar. Kontakta oss om länken har gått ut eller om du inte känner igen inbjudan." });
    }
    case "staff-account": {
      const { actionUrl, roleName } = variables as EmailTemplateVariables["staff-account"];
      return renderLayout({ subject: `Ditt ${brand.brandName}-konto är skapat`, heading: "Välkommen till FaddeBo", preview: "Välj ett lösenord för ditt nya personalkonto.",
        paragraphs: ["Hej!", "Ett personalkonto har skapats åt dig. Välj ett eget lösenord för att aktivera din inloggning. Efter inloggning ser du de funktioner som ingår i din behörighet."],
        details: [{ label: "Din roll", value: roleName }], action: { url: actionUrl, label: "Välj ditt lösenord" }, note: "Om länken har gått ut kan du begära en ny via Glömt lösenord. Kontakta oss om du inte känner igen kontot." });
    }
    case "password-reset": {
      const { actionUrl } = variables as LinkVariables;
      return renderLayout({ subject: `Återställ ditt lösenord hos ${brand.brandName}`, heading: "Välj ett nytt lösenord", preview: "Använd länken för att återställa ditt lösenord.",
        paragraphs: ["Hej!", "Vi har fått en begäran om att återställa lösenordet till ditt FaddeBo-konto. Följ länken för att välja ett nytt lösenord."], action: { url: actionUrl, label: "Återställ lösenordet" },
        note: "Om du inte begärde en återställning kan du bortse från mejlet. Ditt lösenord ändras först när du själv väljer ett nytt. Begär en ny länk om den här har gått ut." });
    }
    case "signing-code": {
      const { code } = variables as EmailTemplateVariables["signing-code"];
      if (!/^\d{6}$/.test(code)) throw new Error("Signeringskoden ska bestå av sex siffror.");
      return renderLayout({ subject: `Signeringskod för ditt avtal hos ${brand.brandName}`, heading: "Din signeringskod", preview: "Använd koden på den öppna signeringssidan.",
        paragraphs: ["Ange koden på signeringssidan i FaddeBo för att bekräfta den avtalssignering som du har påbörjat.", "Koden gäller i 10 minuter och kan bara användas en gång."], code,
        note: "Dela inte koden med någon. Om du inte har begärt en signeringskod ska du inte använda den. Kontakta oss om du behöver hjälp." });
    }
    case "guest-maintenance-received": {
      const v=variables as EmailTemplateVariables["guest-maintenance-received"];
      return renderLayout({subject:"Felanmälan #"+v.reference+" mottagen",heading:"Vi har tagit emot din felanmälan",preview:"Din anmälan är registrerad.",paragraphs:["Tack för din anmälan. Ansvarig personal återkommer via kontaktuppgifterna du angav."],details:[{label:"Ärendenummer",value:"#"+v.reference}],note:"Vid akut fara, ring 112."});
    }
    case "guest-maintenance-reply": {
      const { reference, body } = variables as EmailTemplateVariables["guest-maintenance-reply"];
      return renderLayout({ subject: `Svar på felanmälan #${reference}`, heading: "Svar på din felanmälan",
        preview: "Förvaltningen har svarat i ditt ärende.", paragraphs: [body],
        details: [{ label: "Ärendenummer", value: `#${reference}` }] });
    }
    case "guest-maintenance-status": {
      const v=variables as EmailTemplateVariables["guest-maintenance-status"];
      return renderLayout({subject:"Felanmälan #"+v.reference+" har uppdaterats",heading:"Din felanmälan har uppdaterats",preview:"Ny status för ditt ärende.",paragraphs:[...(v.scheduleChange ? [v.scheduleChange] : []),"Kontakta oss om du har frågor om ärendet."],details:[{label:"Ärendenummer",value:"#"+v.reference},{label:"Status",value:v.statusLabel}]});
    }
    case "interest-received": {
      const v=variables as EmailTemplateVariables["interest-received"];
      return renderLayout({subject:"Din intresseanmälan är mottagen",heading:"Tack för ditt bostadsintresse",preview:"Din intresseanmälan är registrerad.",paragraphs:["Vi har tagit emot din intresseanmälan och återkommer när vi kan. En intresseanmälan är inte en reservation eller garanti om bostad."],details:[{label:"Referens",value:v.reference}]});
    }
    case "interest-internal": {
      const v=variables as EmailTemplateVariables["interest-internal"];
      return renderLayout({subject:"Ny intresseanmälan",heading:"En ny intresseanmälan har kommit in",preview:"Öppna administrationen för att hantera intresset.",paragraphs:["En ny intresseanmälan finns i FaddeBo. Kontaktuppgifterna finns i den behörighetsstyrda administrationen."],details:[{label:"Referens",value:v.reference}],action:{url:v.actionUrl,label:"Öppna intresseanmälningar"}});
    }
    case "maintenance-received": {
      const v = variables as MaintenanceVariables;
      return renderLayout({ subject: `Felanmälan #${v.requestNumber} är mottagen`, heading: "Vi har tagit emot din felanmälan", preview: "Följ ärendet och lämna kompletteringar på Mina sidor.",
        paragraphs: [`Hej${v.reporterName ? ` ${v.reporterName}` : ""}!`, "Din felanmälan är registrerad och synlig för ansvarig personal. Du kan följa ärendet och lämna kompletteringar på Mina sidor."],
        details: [{ label: "Ärende", value: `#${v.requestNumber} · ${v.title}` }, { label: "Plats och kategori", value: `${v.location ?? "Allmänt utrymme"} · ${v.category}` }],
        action: { url: v.actionUrl, label: "Följ din felanmälan" }, note: "Det här är en automatisk mottagningsbekräftelse. Vid akut fara för liv, hälsa eller egendom ska du ringa 112." });
    }
    case "maintenance-internal": {
      const v = variables as EmailTemplateVariables["maintenance-internal"];
      return renderLayout({ subject: `${v.isEmergency ? "AKUT · " : ""}Ny felanmälan #${v.requestNumber}: ${v.title}`, heading: v.isEmergency ? "En akut felanmälan har kommit in" : "En ny felanmälan har kommit in", preview: "Öppna personalportalen för att bedöma och hantera ärendet.",
        paragraphs: ["En felanmälan har registrerats i FaddeBo. Öppna personalportalen för att se underlag och hantera ärendet."],
        details: [{ label: "Ärende", value: `#${v.requestNumber} · ${v.title}` }, { label: "Plats och kategori", value: `${v.location ?? "Allmänt utrymme"} · ${v.category}` }, { label: "Beskrivning", value: v.description }, { label: "Anmälare", value: [v.reporterName ?? "Ej angivet", v.reporterEmail, v.reporterPhone].filter(Boolean).join(" · ") }],
        action: { url: v.actionUrl, label: "Öppna felanmälningar" }, note: "Internt ärendemeddelande. Hantera personuppgifterna i FaddeBo och dela dem endast med behöriga." });
    }
    case "maintenance-status": {
      const v = variables as EmailTemplateVariables["maintenance-status"];
      return renderLayout({ subject: `Felanmälan #${v.requestNumber} har status ${v.statusLabel}`, heading: "Din felanmälan har uppdaterats", preview: "Se aktuell status och ärendets nästa steg på Mina sidor.",
        paragraphs: ["Hej!", ...(v.scheduleChange ? [v.scheduleChange] : []), "Det finns en statusuppdatering för din felanmälan. Du hittar den senaste informationen i ärendet på Mina sidor."],
        details: [{ label: "Ärendenummer", value: `#${v.requestNumber}` }, { label: "Status", value: v.statusLabel, emphasize: true }], action: { url: v.actionUrl, label: "Öppna din felanmälan" } });
    }
    default: throw new Error("Okänd e-postmall.");
  }
}

/** Synthetic fixtures only; these are safe to render without contacting anyone. */
export const EMAIL_TEMPLATE_PREVIEWS: readonly EmailTemplatePreview[] = [
  { id: "tenant-invitation", label: "Inbjudan till Mina sidor", variables: { actionUrl: "https://faddebo.se/aktivera/EXEMPELTOKEN" } },
  { id: "staff-account", label: "Personalkonto", variables: { actionUrl: "https://faddebo.se/aterstall-losenord", roleName: "Fastighetsvärd / förvaltare" } },
  { id: "password-reset", label: "Lösenordsåterställning", variables: { actionUrl: "https://faddebo.se/aterstall-losenord" } },
  { id: "signing-code", label: "Signeringskod", variables: { code: "123456" } },
  { id: "guest-maintenance-received", label: "Felanmälan utan konto mottagen", variables: { reference: "1234" } },
  { id: "guest-maintenance-reply", label: "Svar på felanmälan utan konto", variables: { reference: "1234", body: "Vi har bokat en tid för att undersöka felet." } },
  { id: "guest-maintenance-status", label: "Felanmälans status utan konto", variables: { reference: "1234", statusLabel: "Pågående" } },
  { id: "interest-received", label: "Intresseanmälan mottagen", variables: { reference: "EXEMPEL" } },
  { id: "interest-internal", label: "Intern intresseanmälan", variables: { reference: "EXEMPEL", actionUrl: "https://faddebo.se/admin/intresseanmalningar" } },
  { id: "maintenance-received", label: "Felanmälan mottagen", variables: { actionUrl: "https://faddebo.se/mina-sidor/felanmalan/exempel", requestNumber: "1234", title: "Exempelärende", category: "Övrigt", location: "Gemensamt utrymme", reporterName: "Exempelnamn" } },
  { id: "maintenance-internal", label: "Intern felanmälan", variables: { actionUrl: "https://faddebo.se/admin/felanmalan", requestNumber: "1234", title: "Exempelärende", category: "Övrigt", location: "Gemensamt utrymme", reporterName: "Exempelnamn", description: "Det här är en påhittad ärendebeskrivning för förhandsvisning.", isEmergency: false } },
  { id: "maintenance-status", label: "Felanmälans status", variables: { actionUrl: "https://faddebo.se/mina-sidor/felanmalan/exempel", requestNumber: "1234", statusLabel: "Pågående" } },
  ...Object.keys(notificationCopy).map((id) => ({ id, label: notificationCopy[id as keyof typeof notificationCopy].heading, variables: { actionUrl: `https://faddebo.se/mina-sidor/${id.startsWith("application") || id === "offer-sent" ? "ansokningar" : id.startsWith("viewing") ? "visningar" : id.startsWith("contract") ? "avtal" : id.startsWith("invoice") ? "fakturor" : id.startsWith("maintenance") ? "felanmalan" : "meddelanden"}` } })) as Array<EmailTemplatePreview>,
];

export const EMAIL_TEMPLATE_IDS = EMAIL_TEMPLATE_PREVIEWS.map(({ id }) => id);
