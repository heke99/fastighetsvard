"use server";

import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { workspaceRecordId } from "@/lib/work-order-workspace";
import { listGuestLocationPropertyUnits, searchGuestLocationProperties } from "@/lib/repositories/guest-maintenance-location";
import type { AdminFormState } from "@/app/admin/actions";

export async function resolveGuestLocation(_previous:AdminFormState, form:FormData):Promise<AdminFormState>{
 const user=await getCurrentUser();
 if(!user?.organizationId||!hasPermission(user.permissions,"maintenance","update"))return {status:"error",message:"Behörighet saknas."};
 const requestId=form.get("requestId"),propertyId=form.get("propertyId"),unitId=form.get("unitId"),expected=form.get("expectedUpdatedAt");
 if(!workspaceRecordId(requestId)||!workspaceRecordId(propertyId)||(unitId&& !workspaceRecordId(unitId))||typeof expected!=="string"||expected.length>80||!Number.isFinite(Date.parse(expected)))return {status:"error",message:"Välj en giltig fastighet och kontrollera ärendets version."};
 if(form.get("locationConfirmed")!=="yes")return {status:"error",message:"Bekräfta att vald plats stämmer med felanmälan."};
 const {error}=await (await createServerSupabaseClient()).rpc("resolve_guest_maintenance_location",{p_request_id:requestId,p_property_id:propertyId,p_unit_id:unitId||null,p_expected_updated_at:expected,p_verify_key:form.get("verifiedKey")==="yes"});
 if(error)return {status:"error",message:error.code==="PT409"?"Ärendet har ändrats. Ladda om innan du sparar igen.":"Kopplingen kunde inte sparas. Kontrollera fastighet, objekt och eventuellt tillträdestillstånd."};
 revalidatePath("/admin/felanmalan");
 return {status:"success",message:"Ärendets koppling är sparad."};
}

export async function searchGuestProperties(requestId: string, address: string, city: string, page: number) {
  if (!workspaceRecordId(requestId) || typeof address !== "string" || typeof city !== "string" || address.length > 200
    || city.length > 100 || !Number.isSafeInteger(page) || page < 1 || page > 100000) throw Error("Ogiltig sökning.");
  return searchGuestLocationProperties(requestId, address.trim(), city.trim(), page);
}

export async function loadGuestPropertyUnits(requestId: string, propertyId: string) {
  if (!workspaceRecordId(requestId) || !workspaceRecordId(propertyId)) throw Error("Ogiltig fastighet.");
  return listGuestLocationPropertyUnits(requestId, propertyId);
}
