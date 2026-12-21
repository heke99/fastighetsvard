"use server";

import { issueIntakeRecoveryProof, verifyIntakeRecoveryProof, verifyIntakeRenewalProof } from "@/lib/public-intake-recovery";
import { createHash } from "node:crypto";
import { getClientIp } from "@/lib/auth";
import { getBranding } from "@/lib/branding";
import { createAdminClient } from "@/lib/supabase/admin";
import { maintenanceIntakeSchema, interestIntakeSchema, publicIntakeFieldErrors, type IntakeKind, type PublicIntakeState } from "@/lib/public-intake";

async function submit(kind: IntakeKind, form: FormData): Promise<PublicIntakeState> {
  const parsed = (kind === "maintenance" ? maintenanceIntakeSchema : interestIntakeSchema).safeParse(Object.fromEntries(form.entries()));
  if (!parsed.success) return { status: "error", message: "Kontrollera uppgifterna och försök igen.", fields: publicIntakeFieldErrors(kind, parsed.error.issues) };
  const { operationId, website: _honeypot, ...raw } = parsed.data;
  const payload = { ...raw, ...("commonArea" in raw ? { commonArea: raw.commonArea === "yes" } : {}) };
  const hash = (value: string) => createHash("sha256").update(value).digest("hex");
  try {
    const admin = createAdminClient();
    const brandSlug = getBranding().brandSlug;
    const requestHash = hash(JSON.stringify(payload));
    const ip = (await getClientIp()) ?? "unknown";
    const checks = [
      { scope: "public-intake-ip", subject: hash(ip), limit: ip==="unknown" ? 20 : 10, window: 3600 },
      { scope: "public-intake-email", subject: hash(raw.email), limit: 4, window: 3600 },
      { scope: "public-intake-global", subject: brandSlug, limit: 120, window: 3600 },
    ];
    for (const check of checks) {
      const { data, error } = await admin.rpc("consume_rate_limit", {p_scope:check.scope,p_subject:check.subject,p_limit:check.limit,p_window_seconds:check.window});
      if (error || data?.allowed !== true) {
        // A rate-limited caller may only recover an exact existing receipt.
        // Never invoke a create RPC here, including when a row is deleted concurrently.
        const { data: brand, error: brandError } = await admin.from("Brand").select("id,organizationId").eq("slug",brandSlug).eq("status","ACTIVE").maybeSingle();
        if (!brandError && brand) {
          const { data: saved, error: savedError } = await admin.from("PublicIntake").select("id,maintenanceRequestId").eq("brandId",brand.id).eq("organizationId",brand.organizationId).eq("operationId",operationId).eq("kind",kind).eq("requestHash",requestHash).maybeSingle();
          if (!savedError && saved) {
            if (kind === "interest") return {status:"saved", reference:String(saved.id), message:"Din intresseanmälan är registrerad."};
            const { data: request, error: requestError } = await admin.from("MaintenanceRequest").select("requestNumber").eq("organizationId",brand.organizationId).eq("id",saved.maintenanceRequestId).maybeSingle();
            if (!requestError && request?.requestNumber != null) return {status:"saved", reference:String(request.requestNumber), message:"Din felanmälan är registrerad."};
          }
        }
        return { status:"error", message:"För många försök eller tillfälligt avbrott. Försök senare eller kontakta oss." };
      }
    }
    const { data, error } = await admin.rpc("submit_public_intake", {
      p_brand_slug: brandSlug, p_operation_id: operationId, p_kind: kind, p_payload: payload,
      p_request_hash: requestHash,
    });
    if (error || !data?.id || (kind === "maintenance" && data.requestNumber == null)) {
      if (kind === "interest" && error?.message === "invalid_interest_listing") {
        return {
          status: "error", fields: { listingSlug: "Annonsen är inte längre tillgänglig." },
          message: "Annonsen är inte längre tillgänglig. Ingen intresseanmälan har registrerats. Välj en annan bostad eller lämna en allmän intresseanmälan.",
        };
      }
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

async function loadActiveBrand(admin: ReturnType<typeof createAdminClient>, brandSlug: string) {
  const { data, error } = await admin.from("Brand")
    .select("id,organizationId").eq("slug", brandSlug).eq("status", "ACTIVE").maybeSingle();
  if (error) throw error;
  return data;
}

export async function renewGuestIntakeRecoveryProof(kind: IntakeKind, operationId: string, proof: string): Promise<string | null> {
  if (kind !== "maintenance" && kind !== "interest") return null;
  const brandSlug = getBranding().brandSlug;
  if (!verifyIntakeRenewalProof(kind, brandSlug, operationId, proof)) return null;

  try {
    const admin = createAdminClient();
    const brand = await loadActiveBrand(admin, brandSlug);
    if (!brand) return null;
    const { data: saved, error } = await admin.from("PublicIntake").select("id")
      .eq("brandId", brand.id).eq("organizationId", brand.organizationId)
      .eq("kind", kind).eq("operationId", operationId).maybeSingle();
    // Renewal applies to an open, unsent form. A saved receipt keeps its original expiry.
    if (error) return null;
    if (saved !== null) return verifyIntakeRecoveryProof(kind, brandSlug, operationId, proof) ? proof : null;
    return issueIntakeRecoveryProof(kind, brandSlug, operationId) ?? null;
  } catch {
    return null;
  }
}

export async function recoverGuestIntake(kind: IntakeKind, operationId: string, proof: string): Promise<PublicIntakeState | null> {
  if (kind !== "maintenance" && kind !== "interest") return null;
  const brandSlug = getBranding().brandSlug;
  if (!verifyIntakeRecoveryProof(kind, brandSlug, operationId, proof)) return null;

  try {
    const admin = createAdminClient();
    const brand = await loadActiveBrand(admin, brandSlug);
    if (!brand) return { status: "idle" };

    const { data: intake, error: intakeError } = await admin.from("PublicIntake")
      .select("id,maintenanceRequestId").eq("brandId", brand.id).eq("organizationId", brand.organizationId)
      .eq("kind", kind).eq("operationId", operationId).maybeSingle();
    if (intakeError) throw intakeError;
    if (kind === "interest" && intake) {
      return { status: "saved", reference: String(intake.id), message: "Din intresseanmälan är registrerad." };
    }
    if (!intake?.maintenanceRequestId) return { status: "idle" };

    const { data: request, error: requestError } = await admin.from("MaintenanceRequest").select("requestNumber")
      .eq("id", intake.maintenanceRequestId).eq("organizationId", brand.organizationId).maybeSingle();
    if (requestError) throw requestError;
    if (request?.requestNumber == null) return { status: "idle" };
    return { status: "saved", reference: String(request.requestNumber), message: "Din felanmälan är registrerad." };
  } catch {
    return { status: "error", message: "Kvittensen kunde inte hämtas just nu. Ladda om sidan för att kontrollera igen." };
  }
}
