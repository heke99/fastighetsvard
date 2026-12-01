import {getCurrentUser} from "@/lib/auth";
import {hasPermission} from "@/lib/permissions";
import {createAdminClient} from "@/lib/supabase/admin";
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){
 const headers={"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"};
 const user=await getCurrentUser();
 if(!user?.organizationId || !hasPermission(user.permissions,"maintenance","read")) return new Response("Behörighet saknas.",{status:403,headers});
 const {id}=await params; const admin=createAdminClient();
 const {data:doc,error}=await admin.from("Document").select("id,organizationId,personId,maintenanceRequestId,storageBucket,storageKey,mimeType").eq("organizationId",user.organizationId).eq("id",id).eq("storageBucket","maintenance-files").is("archivedAt",null).maybeSingle();
 if(error) return new Response("Dokumentkontroll misslyckades.",{status:503,headers});
 if(!doc?.maintenanceRequestId || doc.storageKey.split("/").length!==4) return new Response("Dokumentet hittades inte.",{status:404,headers});
 if(doc.personId){
   if(!doc.storageKey.startsWith(`${user.organizationId}/${doc.personId}/${doc.maintenanceRequestId}/`))return new Response("Dokumentet hittades inte.",{status:404,headers});
   const {data:person,error:personError}=await admin.from("Person").select("protectedIdentity").eq("organizationId",user.organizationId).eq("id",doc.personId).maybeSingle();
   if(personError||!person||person.protectedIdentity) return new Response("Dokumentet behöver hanteras via skyddad personvy.",{status:403,headers});
   const {data:parent,error:requestError}=await admin.from("MaintenanceRequest").select("id").eq("id",doc.maintenanceRequestId).eq("organizationId",user.organizationId).eq("personId",doc.personId).maybeSingle();
   if(requestError || !parent) return new Response("Ärendet kunde inte verifieras.",{status:404,headers});
 }else{
   if(!doc.id.startsWith(`${doc.maintenanceRequestId}-guest-image-`) || !doc.storageKey.startsWith(`${user.organizationId}/guest/${doc.maintenanceRequestId}/`))return new Response("Dokumentet hittades inte.",{status:404,headers});
   const [guest,parent]=await Promise.all([
     admin.from("PublicIntake").select("id").eq("organizationId",user.organizationId).eq("kind","maintenance").eq("maintenanceRequestId",doc.maintenanceRequestId).maybeSingle(),
     admin.from("MaintenanceRequest").select("id").eq("organizationId",user.organizationId).eq("id",doc.maintenanceRequestId).is("personId",null).maybeSingle()
   ]);
   if(guest.error||parent.error||!guest.data||!parent.data)return new Response("Ärendet kunde inte verifieras.",{status:404,headers});
 }
 const preview=new URL(request.url).searchParams.get("visning")==="bild";
 if(preview && !["image/jpeg","image/png","image/webp","image/avif"].includes(doc.mimeType)) return new Response("Filen kan endast laddas ner.",{status:415,headers});
 const {data,error:storageError}=await admin.storage.from("maintenance-files").createSignedUrl(doc.storageKey,60,{download:!preview});
 if(storageError||!data) return new Response("Dokumentfilen kunde inte hämtas.",{status:503,headers});
 return new Response(null,{status:303,headers:{...headers,Location:data.signedUrl}});
}
