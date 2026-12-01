import "server-only";
import {revalidatePath} from "next/cache";
import {requireOperationalPermission} from "@/lib/auth";
import {propertyScopeForPermission} from "@/lib/permissions";
import {listingTargetInScope} from "@/lib/repositories/operational-property";
import {createAdminClient} from "@/lib/supabase/admin";
import {LISTING_MEDIA_CAPTION_MAX} from "@/lib/listing-upload";
import type {AdminFormState} from "@/app/admin/actions";

export async function editListingGallery(form:FormData,action:"remove"|"cover"|"caption"|"reorder",message:string):Promise<AdminFormState>{
 try{
  const user=await requireOperationalPermission("listings","update");
  const listingId=String(form.get("listingId")??"");
  const mediaId=String(form.get("mediaId")??"");
  const validId=(x:unknown):x is string=>typeof x==="string"&&/^[a-zA-Z0-9_-]{1,128}$/.test(x);
  if(!validId(listingId)||!await listingTargetInScope(user.organizationId!,propertyScopeForPermission(user,"listings","update"),{listingId}))return {status:"error",message:"Annonsen hittades inte. Ladda om sidan."};
  const values:Record<string,unknown>={mediaId};
  if(action==="reorder"){
   const expected:unknown=JSON.parse(String(form.get("expectedIds")??"null")),next:unknown=JSON.parse(String(form.get("mediaIds")??"null"));
   const valid=(x:unknown):x is string[]=>Array.isArray(x)&&x.length<=1000&&x.every(validId);
   if(!valid(expected)||!valid(next))return {status:"error",message:"Bildordningen är ogiltig."};
   values.expectedIds=expected;values.mediaIds=next;
  }else if(!validId(mediaId))return {status:"error",message:"Bilden saknas."};
  if(action==="caption"){
    const input=form.get("caption");
    if(typeof input!=="string")return {status:"error",message:"Bildtext saknas."};
    const caption=input.trim().replace(/\s+/g," ");
    if(caption.length>LISTING_MEDIA_CAPTION_MAX)return {status:"error",message:"Bildtexten är för lång."};
    values.caption=caption||null;
  }
  const {data,error}=await createAdminClient().rpc("edit_listing_media_gallery",{p_organization_id:user.organizationId!,p_user_id:user.id,p_listing_id:listingId,p_action:action,p_values:values});
  if(error||data!==true)return {status:"error",message:"Bilderna kunde inte uppdateras. Ladda om sidan och försök igen."};
  revalidatePath("/admin/annonser");revalidatePath(`/admin/annonser/${listingId}/forhandsvisning`);
  revalidatePath("/annons/[slug]","page");
  return {status:"success",message};
 }catch{return {status:"error",message:"Bilderna kunde inte uppdateras. Försök igen."};}
}
