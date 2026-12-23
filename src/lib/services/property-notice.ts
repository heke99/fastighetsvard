import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { resolveEmailFrom } from "@/lib/email";
import { cleanEnvValue } from "@/lib/env-value";

export type Contact = { id: string; name: string; email: string | null; source: string };

export async function sendPropertyNotice(organizationId: string, userId: string, property: string,
  reviewed: Contact[], fresh: Contact[], form: FormData) {
  const subject = String(form.get("subject") ?? "").trim();
  const text = String(form.get("body") ?? "").trim();
  const ids = new Set(form.getAll("recipient"));
  if (!subject || /[\r\n]/.test(subject) || subject.length > 200 || !text || text.length > 8000 ||
      !ids.size || ids.size > 100 || form.get("operational") !== "yes") return "Kontrollera innehåll och mottagare.";
  const selected = fresh.filter(p => ids.has(p.id));
  const addresses = selected.map(p => p.email?.trim().toLowerCase());
  if (selected.length !== ids.size || new Set(addresses).size !== ids.size ||
      selected.some(p => !z.string().email().safeParse(p.email).success ||
        !reviewed.some(r => r.id === p.id && r.name === p.name && r.email === p.email && r.source === p.source))) {
    return "Urvalet har ändrats eller innehåller ogiltiga adresser. Ladda om och granska på nytt.";
  }
  return deliverNotice(organizationId,userId,"property",property,addresses as string[],subject,text);
}

export async function sendCustomerNotice(organizationId:string,userId:string,reviewed:Contact,fresh:Contact|null,form:FormData) {
  if (!fresh || fresh.id!==reviewed.id || fresh.name!==reviewed.name || fresh.email!==reviewed.email ||
      !fresh.email || !z.string().email().safeParse(fresh.email).success) {
    return "Kontaktuppgifterna har ändrats eller är ogiltiga. Ladda om kundkortet.";
  }
  const subject = String(form.get("subject") ?? "").trim();
  const text = String(form.get("body") ?? "").trim();
  if (!subject || /[\r\n]/.test(subject) || subject.length>200 || !text || text.length>8000 ||
      form.get("confirm")!=="yes") return "Granska ämne, meddelande och mottagare.";
  return deliverNotice(organizationId,userId,"person",fresh.id,[fresh.email],subject,text);
}

async function deliverNotice(organizationId:string,userId:string,entityType:"property"|"person",entityId:string,
  addresses:string[], subject:string, text:string) {
  const apiKey = cleanEnvValue(process.env.RESEND_API_KEY);
  if (!apiKey || process.env.VERCEL_ENV !== "production") return "Direktutskick är inte aktiverat här.";
  const messages = addresses.sort().map(to => ({ from: resolveEmailFrom(), to: [to], subject, text }));
  const key = createHash("sha256").update(JSON.stringify([organizationId,entityType==="person" ? "person:"+entityId : entityId,messages])).digest("hex");
  const event = { organizationId, userId, entityType, entityId, correlationId: key };
  await audit({ ...event, action: entityType==="person" ? "customer_notice_requested" : "property_notice_requested", after: { count: messages.length } });
  try {
    const response = await fetch("https://api.resend.com/emails/batch", {
      method: "POST", signal: AbortSignal.timeout(12000),
      headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json", "Idempotency-Key": key },
      body: JSON.stringify(messages),
    });
    if (response.ok) {
      const result = await response.json();
      const receipts = z.array(z.object({id:z.string().uuid()})).length(messages.length).safeParse(result?.data);
      if (receipts.success) {
        await audit({ ...event, action: entityType==="person" ? "customer_notice_accepted" : "property_notice_accepted", after: { receipts: receipts.data } });
        return "Resend har tagit emot " + (messages.length === 1 ? "ett mejl" : messages.length + " separata mejl") + ". Leverans är ännu inte bekräftad.";
      }
    }
  } catch { /* No automatic retry after an uncertain provider response. */ }
  return "Utskicket kunde inte bekräftas. Kontrollera Resend innan du försöker igen.";
}
