import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { cleanEnvValue } from "@/lib/env-value";
import { createAdminClient } from "@/lib/supabase/admin";

const eventSchema = z.object({
  type: z.enum(["email.sent", "email.delivery_delayed", "email.delivered", "email.failed",
    "email.suppressed", "email.bounced", "email.complained"]),
  created_at: z.iso.datetime({ offset: true }),
  data: z.object({ email_id: z.uuid() }),
});

// Resend signs the exact bytes with the Standard Webhooks (Svix) scheme.
export async function POST(request: Request) {
  const secret = cleanEnvValue(process.env.RESEND_WEBHOOK_SECRET);
  if (!secret || !/^whsec_[A-Za-z0-9+/]{22,}={0,2}$/.test(secret)) return new Response(null, { status: 503 });
  const id = request.headers.get("svix-id") ?? "";
  const timestamp = request.headers.get("svix-timestamp") ?? "";
  const signatures = request.headers.get("svix-signature") ?? "";
  if (!/^[\w-]{1,160}$/.test(id) || !/^\d{10}$/.test(timestamp)
    || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return new Response(null, { status: 401 });
  const limit = 256 * 1024;
  if (Number(request.headers.get("content-length")) > limit) return new Response(null, { status: 413 });
  const body = Buffer.from(await request.arrayBuffer());
  if (body.length > limit) return new Response(null, { status: 413 });
  const expected = createHmac("sha256", Buffer.from(secret.slice(6), "base64"))
    .update(id + "." + timestamp + ".").update(body).digest();
  const valid = signatures.split(" ").some(value => {
    if (!/^v1,[A-Za-z0-9+/]{43}=$/.test(value)) return false;
    return timingSafeEqual(expected, Buffer.from(value.slice(3), "base64"));
  });
  if (!valid) return new Response(null, { status: 401 });
  let event;
  try { event = eventSchema.safeParse(JSON.parse(body.toString("utf8"))); }
  catch { return new Response(null, { status: 400 }); }
  if (!event.success) return new Response(null, { status: 204 });
  const { type, data, created_at } = event.data;
  const result = await createAdminClient().rpc("record_portal_mail_event", {
    p_provider_id: data.email_id, p_event: type.slice(6), p_time: created_at, p_event_id: id,
  });
  // A fast callback can precede the worker's durable acknowledgement.
  if (result.error || (!result.data && Date.now() - Date.parse(created_at) < 300_000)) {
    return new Response(null, { status: 503 });
  }
  return new Response(null, { status: 204 });
}
