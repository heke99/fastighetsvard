"use server";

import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { workspaceRecordId } from "@/lib/work-order-workspace";
import type { AdminFormState } from "@/app/admin/actions";

export async function resolveGuestLocation(_previous:AdminFormState, form:FormData):Promise<AdminFormState>{
 const user=await getCurrentUser();
 if(!user?.organizationId||!hasPermission(user.permissions,"maintenance","update"))return {status:"error",message:"Behörighet saknas."};
 const requestId=form.get("requestId"),propertyId=form.get("propertyId"),unitId=form.get("unitId"),expected=form.get("expectedUpdatedAt");
 if(!workspaceRecordId(requestId)||!workspaceRecordId(propertyId)||(unitId&& !workspaceRecordId(unitId))||typeof expected!=="string"||expected.length>80||!Number.isFinite(Date.parse(expected)))return {status:"error",message:"Välj en giltig fastighet och kontrollera ärendets version."};
 const {error}=await (await createServerSupabaseClient()).rpc("resolve_guest_maintenance_location",{p_request_id:requestId,p_property_id:propertyId,p_unit_id:unitId||null,p_expected_updated_at:expected,p_verify_key:form.get("verifiedKey")==="yes"});
 if(error)return {status:"error",message:error.code==="PT409"?"Ärendet har ändrats. Ladda om innan du sparar igen.":"Kopplingen kunde inte sparas. Kontrollera fastighet, objekt och eventuellt tillträdestillstånd."};
 revalidatePath("/admin/felanmalan");
 return {status:"success",message:"Ärendets koppling är sparad."};
}
