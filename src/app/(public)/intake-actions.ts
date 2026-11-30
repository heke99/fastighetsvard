"use server";

import { createHash } from "node:crypto";
import { getClientIp } from "@/lib/auth";
import { getBranding } from "@/lib/branding";
import { createAdminClient } from "@/lib/supabase/admin";
import { maintenanceIntakeSchema, interestIntakeSchema, type IntakeKind, type PublicIntakeState } from "@/lib/public-intake";

async function submit(kind: IntakeKind, form: FormData): Promise<PublicIntakeState> {
  const parsed = (kind === "maintenance" ? maintenanceIntakeSchema : interestIntakeSchema).safeParse(Object.fromEntries(form.entries()));
  if (!parsed.success) return { status: "error", message: "Kontrollera uppgifterna och försök igen.", fields: Object.fromEntries(parsed.error.issues.map(issue => [String(issue.path[0]), "Kontrollera fältet."])) };
  const { operationId, website: _honeypot, ...raw } = parsed.data;
  const payload = { ...raw, ...("commonArea" in raw ? { commonArea: raw.commonArea === "yes" } : {}) };
  const admin = createAdminClient();
  const hash = (value: string) => createHash("sha256").update(value).digest("hex");
  try {
    const ip = (await getClientIp()) ?? "unknown";
    const checks = [
      { scope: "public-intake-ip", subject: hash(ip), limit: ip==="unknown" ? 20 : 10, window: 3600 },
      { scope: "public-intake-email", subject: hash(raw.email), limit: 4, window: 3600 },
      { scope: "public-intake-global", subject: getBranding().brandSlug, limit: 120, window: 3600 },
    ];
    for (const check of checks) {
      const { data, error } = await admin.rpc("consume_rate_limit", {p_scope:check.scope,p_subject:check.subject,p_limit:check.limit,p_window_seconds:check.window});
      if (error || data?.allowed !== true) return { status:"error", message:"För många försök eller tillfälligt avbrott. Försök senare eller kontakta oss." };
    }
    const { data, error } = await admin.rpc("submit_public_intake", {
      p_brand_slug: getBranding().brandSlug, p_operation_id: operationId, p_kind: kind, p_payload: payload,
      p_request_hash: hash(JSON.stringify(payload)),
    });
    if (error || !data?.id) {
      console.error("Public intake RPC failed", { kind, code: error?.code ?? "missing_receipt" });
      return { status:"error", message: error?.code==="PT409" ? "Detta inskick har redan behandlats med andra uppgifter. Ladda om sidan för en ny anmälan." : "Anmälan kunde inte bekräftas. Försök igen med samma uppgifter eller kontakta oss." };
    }
    const reference = kind==="maintenance" ? String(data.requestNumber) : String(data.id);
    return { status:"saved", reference, message: kind==="maintenance" ? "Din felanmälan är registrerad." : "Din intresseanmälan är registrerad." };
  } catch (error) {
    console.error("Public intake failed", {kind, errorType: error instanceof Error ? error.name : "unknown"});
    return { status:"error", message:"Anmälan kunde inte bekräftas. Försök igen eller kontakta oss." };
  }
}
export async function submitGuestMaintenance(_previous:PublicIntakeState,form:FormData):Promise<PublicIntakeState>{return submit("maintenance",form);}
export async function submitGuestInterest(_previous:PublicIntakeState,form:FormData):Promise<PublicIntakeState>{return submit("interest",form);}
