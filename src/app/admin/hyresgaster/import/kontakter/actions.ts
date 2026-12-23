"use server";

import { hasPermission } from "@/lib/permissions";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { contactImportAllowed } from "@/lib/import-switches";
import { parseContacts } from "@/lib/contact-import";
import { createAdminClient } from "@/lib/supabase/admin";
import { signTenantImportPreview, verifyTenantImportPreview } from "@/lib/services/tenants";

export type ContactReceipt = { message: string; proof?: string; decision?: string; saved?: boolean };

export async function importContacts(_prior: ContactReceipt, form: FormData): Promise<ContactReceipt> {
  const actor = await getCurrentUser({ onUnavailable: "throw" });
  if (!actor?.organizationId || actor.supplierId || !contactImportAllowed(actor.permissions)) return {message:"Kontaktimport är inte tillgänglig."};
  const csv = String(form.get("csv") ?? "");
  const save = form.get("intent") === "save";
  const decision = String(form.get("decision") ?? "");
  const choice = String(form.get("propertyChoice") || "auto");
  const prefix = choice === "auto" ? "contacts:" : "contacts:" + choice + ":";
  const binding = prefix + decision;
  let summary = choice === "auto" ? "Automatisk adressmatchning." : "Ingen fastighetskoppling.";
  if (choice !== "auto" && choice !== "none") {
    if (!hasPermission(actor.permissions,"properties","read")) return {message:"Behörighet saknas."};
    const { data: property } = await createAdminClient().from("Property").select("address,city")
      .eq("organizationId",actor.organizationId).eq("id",choice).maybeSingle();
    if (!property) return {message:"Välj en tillgänglig fastighet."};
    summary = "Alla nya kunder får rollen hyresgäst och kopplas till " + property.address + ", " + property.city + ".";
  }
  if (save && (!decision || !verifyTenantImportPreview(String(form.get("proof") ?? ""),actor.organizationId,actor.id,csv,binding))) {
    return {message:"Granska kontaktfilen på nytt."};
  }
  let rows;
  try { rows = parseContacts(csv); }
  catch (error) { return {message:error instanceof Error ? error.message : "Kontrollera filen."}; }
  const {data,error} = await createAdminClient().rpc("import_contacts_only",{
    p_org:actor.organizationId,p_actor:actor.id,p_rows:choice === "auto" ? rows : rows.map(row=>({...row,propertyChoice:choice})),p_expected:save ? decision : null,
  });
  if (error || !Array.isArray(data?.conflicts)) return {message:"Importen kunde inte bekräftas. Granska filen igen."};
  if (data.conflicts.length) return {message:`Manuell granskning krävs för datarad ${data.conflicts.join(", ")}. Ingenting sparades.`};
  if (save && data.groupId) {
    revalidatePath("/admin/hyresgaster");
    revalidatePath("/admin/fastigheter","layout");
    revalidatePath("/admin/hyresgaster/import/kontakter");
    return {saved:true,message:`${data.replayed ? "Redan behandlad fil." : "Kontaktimport klar."} ${data.created} nya kontakter. Importgrupp ${data.groupId}.`};
  }
  if (save || !/^[0-9a-f]{64}$/.test(data.decision ?? "")) return {message:"Granska filen igen."};
  return {message:`${rows.length} kontakter, ${data.new} nya. Befintliga kontakter ändras inte. ${summary}`,decision:data.decision,
    proof:signTenantImportPreview(actor.organizationId,actor.id,csv,prefix+data.decision)};
}
