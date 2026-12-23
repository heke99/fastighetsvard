import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { canSendOperationalNotice } from "@/lib/staff-messages";
import { sendCustomerNotice } from "@/lib/services/property-notice";
import { createAdminClient } from "@/lib/supabase/admin";
import { CustomerMailForm } from "./CustomerMailForm";

export function canMailCustomer(user:CurrentUser) {
  return !user.supplierId && hasPermission(user.permissions,"persons","read")
    && canSendOperationalNotice(user.permissions);
}

export function CustomerMail({actorId,organizationId,id,name,email}:{
  actorId:string; organizationId:string; id:string; name:string; email:string;
}) {
  const expires = Date.now()+30*60_000;
  async function send(form:FormData) {
    "use server";
    const actor = await getCurrentUser({onUnavailable:"throw"});
    if (!actor || actor.id!==actorId || actor.organizationId!==organizationId ||
        !canMailCustomer(actor) || Date.now()>expires) return "Behörighet saknas eller sidan har gått ut. Ladda om.";
    const {data,error} = await createAdminClient().from("Person").select("id,firstName,lastName,email")
      .eq("organizationId",organizationId).eq("id",id).eq("protectedIdentity",false)
      .is("gdprAnonymizedAt",null).maybeSingle();
    if (error || !data) return "Kunden kunde inte kontrolleras. Inget har skickats.";
    return sendCustomerNotice(organizationId,actorId,{id,name,email,source:"person"},
      {id:data.id,name:data.firstName+" "+data.lastName,email:data.email,source:"person"},form);
  }
  return <CustomerMailForm email={email} name={name} send={send}/>;
}
