import Link from "next/link";
import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { propertyChoices } from "@/lib/repositories/admin-records";
import { createAdminClient } from "@/lib/supabase/admin";
import { PropertyChoice } from "./PropertyChoice";

export async function ContactProperty({organizationId,id,canUpdate}:{
  organizationId:string; id:string; canUpdate:boolean;
}) {
  const {data,error} = await createAdminClient().from("admin_property_contacts")
    .select("propertyId,source,revision,choice").eq("organizationId",organizationId).eq("id",id);
  if (error) return <p role="alert">Kunde inte läsa fastighetskopplingen.</p>;
  if (!data?.length) return null;
  const properties = await propertyChoices(organizationId);
  const revision = data[0].revision;
  const choice = data[0].choice ?? "auto";
  async function save(form: FormData) {
    "use server";
    const actor = await getCurrentUser({onUnavailable:"throw"});
    if (!actor || actor.organizationId!==organizationId || actor.supplierId ||
        !hasPermission(actor.permissions,"persons","read") || !hasPermission(actor.permissions,"persons","update") ||
        !hasPermission(actor.permissions,"properties","read")) return false;
    const {data:ok,error:failed} = await createAdminClient().rpc("assign_contact_property",{
      p_actor:actor.id,p_org:organizationId,p_person:id,p_revision:revision,p_choice:String(form.get("property") ?? ""),
    });
    if (failed || ok!==true) return false;
    revalidatePath("/admin/hyresgaster","layout");
    revalidatePath("/admin/fastigheter","layout");
    return true;
  }
  return <section className="space-y-2 rounded-lg border p-4">
    <h2 className="font-semibold">Fastighetskoppling</h2>
    {data.map(row=>{
      const property = properties.find(p=>p.id===row.propertyId);
      return property ? <p key={property.id}>
        <Link className="min-w-11 inline-flex min-h-11 max-w-full items-center underline" href={"/admin/fastigheter/"+encodeURIComponent(property.id)}>{property.address}, {property.city}</Link>
        {row.source==="contract" ? " · Aktivt avtal" : row.source==="assigned" ? " · Vald fastighet" : " · Matchad fakturaadress"}
      </p> : <p key="none">Ingen koppling</p>;
    })}
    {canUpdate && data.length===1 && data[0].source!=="contract" && <>
      <p className="text-sm">Välj en fastighet och spara för att bekräfta hyresgästrollen. Automatisk adressmatchning ger ingen roll. Fakturaadressen och avtalen behålls.</p>
      <PropertyChoice key={revision ?? "initial"} save={save} choice={choice} properties={properties}/>
    </>}
  </section>;
}
