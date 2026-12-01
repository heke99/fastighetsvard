"use server";

import { createHash } from "node:crypto";
import { getClientIp } from "@/lib/auth";
import { getBranding } from "@/lib/branding";
import { createAdminClient } from "@/lib/supabase/admin";
import { readGuestImageInputs, normalizeGuestImages, finalizeGuestMaintenanceImages, type GuestImageInput } from "@/lib/repositories/guest-maintenance-images";
import { maintenanceIntakeSchema, interestIntakeSchema, type IntakeKind, type PublicIntakeState } from "@/lib/public-intake";

async function submit(kind: IntakeKind, form: FormData): Promise<PublicIntakeState> {
  const parsed = (kind === "maintenance" ? maintenanceIntakeSchema : interestIntakeSchema).safeParse(Object.fromEntries(form.entries()));
  if (!parsed.success) return { status: "error", message: "Kontrollera uppgifterna och försök igen.", fields: Object.fromEntries(parsed.error.issues.map(issue => [String(issue.path[0]), "Kontrollera fältet."])) };
  const { operationId, website: _honeypot, ...raw } = parsed.data;
  let images: GuestImageInput[] = [];
  try { if(kind==="maintenance") images=await readGuestImageInputs(form); } catch(error) { return {status:"error",message:"Kontrollera bilagorna.",fields:{guestImages:error instanceof Error?error.message:"Ogiltiga bilder."}}; }
  const payload = { ...raw, ...("commonArea" in raw ? { commonArea: raw.commonArea === "yes" } : {}), ...(images.length?{imageManifest:images.map(({name,digest})=>({name,digest}))}:{}) };
  const hash = (value: string) => createHash("sha256").update(value).digest("hex");
  try {
    const admin = createAdminClient();
    const brandSlug = getBranding().brandSlug;
    const requestHash = hash(JSON.stringify(payload));
    let normalizedImages: Awaited<ReturnType<typeof normalizeGuestImages>> | undefined;
    async function acknowledgeMaintenance(intakeId:string,reference:string):Promise<PublicIntakeState>{
      if(images.length){try{await finalizeGuestMaintenanceImages({brandSlug,operationId,requestHash,intakeId,images:normalizedImages ?? await normalizeGuestImages(images)});}catch{return {status:"error",reference,message:`Felanmälan är registrerad (referens ${reference}), men alla bilder kunde inte bekräftas. Behåll samma uppgifter och välj samma bilder om de har försvunnit, och försök igen.`};}}
      return {status:"saved",reference,message:"Din felanmälan är registrerad."};
    }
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
            if (!requestError && request?.requestNumber != null) return await acknowledgeMaintenance(String(saved.id),String(request.requestNumber));
          }
        }
        return { status:"error", message:"För många försök eller tillfälligt avbrott. Försök senare eller kontakta oss." };
      }
    }
    if(images.length) { try {normalizedImages=await normalizeGuestImages(images);} catch {return {status:"error",message:"Kontrollera bilagorna.",fields:{guestImages:"En eller flera filer kunde inte läsas som bilder."}};} }
    const { data, error } = await admin.rpc("submit_public_intake", {
      p_brand_slug: brandSlug, p_operation_id: operationId, p_kind: kind, p_payload: payload,
      p_request_hash: requestHash,
    });
    if (error || !data?.id || (kind === "maintenance" && data.requestNumber == null)) {
      console.error("Public intake RPC failed", { kind, code: error?.code ?? "missing_receipt" });
      return { status:"error", message: error?.code==="PT409" ? "Detta inskick har redan behandlats med andra uppgifter. Ladda om sidan för en ny anmälan." : "Anmälan kunde inte bekräftas. Försök igen med samma uppgifter eller kontakta oss." };
    }
    const reference = kind==="maintenance" ? String(data.requestNumber) : String(data.id);
    if(kind==="maintenance")return await acknowledgeMaintenance(String(data.id),reference);
    return { status:"saved", reference, message: "Din intresseanmälan är registrerad." };
  } catch (error) {
    console.error("Public intake failed", {kind, errorType: error instanceof Error ? error.name : "unknown"});
    return { status:"error", message:"Anmälan kunde inte bekräftas. Försök igen eller kontakta oss." };
  }
}
export async function submitGuestMaintenance(_previous:PublicIntakeState,form:FormData):Promise<PublicIntakeState>{return submit("maintenance",form);}
export async function submitGuestInterest(_previous:PublicIntakeState,form:FormData):Promise<PublicIntakeState>{return submit("interest",form);}
