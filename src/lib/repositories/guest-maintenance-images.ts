import "server-only";
import {createHash} from "node:crypto";
import sharp from "sharp";
import {createAdminClient} from "@/lib/supabase/admin";

const BUCKET="maintenance-files";
const MAX_TOTAL=3*1024*1024;
const MAX_FILES=3;
const HOUR=3600000;
const timestamp=(value:unknown)=>Date.parse(/(?:Z|[+-]\d\d:\d\d)$/i.test(String(value))?String(value):String(value)+"Z");
const digest=(bytes:Buffer)=>createHash("sha256").update(bytes).digest("hex");
export type GuestImageInput={name:string;digest:string;bytes:Buffer};
type NormalizedImage={name:string;digest:string;bytes:Buffer};
const accepted=new Set(["image/jpeg","image/png","image/webp"]);

export async function readGuestImageInputs(form:FormData):Promise<GuestImageInput[]>{
 const files=form.getAll("guestImages").filter(value=>!(value instanceof File&&value.size===0&&!value.name));
 if(files.length>MAX_FILES||files.some(value=>!(value instanceof File)||!accepted.has(value.type)||value.size<1)||files.reduce((sum,value)=>sum+(value instanceof File?value.size:0),0)>MAX_TOTAL)throw Error("Välj högst tre bilder i JPG, PNG eller WebP, sammanlagt högst 3 MB.");
 return Promise.all(files.map(async value=>{const file=value as File;const bytes=Buffer.from(await file.arrayBuffer());const name=file.name.replace(/[^\p{L}\p{N} ._-]/gu,"_").trim().slice(0,120)||"bild";return {name,digest:digest(bytes),bytes};}));
}
export async function normalizeGuestImages(images:GuestImageInput[]):Promise<NormalizedImage[]>{
 const output:NormalizedImage[]=[];
 for(const image of images){
  const source=sharp(image.bytes,{failOn:"warning",limitInputPixels:25_000_000,pages:1});
  const metadata=await source.metadata();
  if(!metadata.width||!metadata.height||!["jpeg","png","webp"].includes(metadata.format??""))throw Error("Ogiltig bild.");
  const bytes=await source.rotate().resize({width:1600,height:1600,fit:"inside",withoutEnlargement:true}).flatten({background:"#ffffff"}).jpeg({quality:82}).timeout({seconds:5}).toBuffer();
  if(bytes.length<1||bytes.length>MAX_TOTAL)throw Error("Bilden är för stor.");
  output.push({name:(image.name.replace(/\.[^.]*$/,"")||"bild")+".jpg",digest:digest(bytes),bytes});
 }
 return output;
}
export async function finalizeGuestMaintenanceImages(input:{brandSlug:string;operationId:string;requestHash:string;intakeId:string;images:NormalizedImage[]}){
 const admin=createAdminClient();
 const {data:brand,error:brandError}=await admin.from("Brand").select("id,organizationId").eq("slug",input.brandSlug).eq("status","ACTIVE").maybeSingle();
 if(brandError||!brand)throw Error("Brand missing");
 const {data:intake,error:intakeError}=await admin.from("PublicIntake").select("maintenanceRequestId").eq("id",input.intakeId).eq("brandId",brand.id).eq("organizationId",brand.organizationId).eq("kind","maintenance").eq("operationId",input.operationId).eq("requestHash",input.requestHash).maybeSingle();
 if(intakeError||!intake?.maintenanceRequestId)throw Error("Intake missing");
 const {data:request,error:requestError}=await admin.from("MaintenanceRequest").select("id,propertyId,unitId,createdAt,status").eq("id",intake.maintenanceRequestId).eq("organizationId",brand.organizationId).is("personId",null).maybeSingle();
 if(requestError||!request)throw Error("Guest case missing");
 const org=String(brand.organizationId),requestId=String(request.id);
 const storage=admin.storage.from(BUCKET);
 for(const [slot,image] of input.images.entries()){
  const id=`${requestId}-guest-image-${slot}`;
  const storageKey=`${org}/guest/${requestId}/${slot}-${image.digest}.jpg`;
  const lookup=()=>admin.from("Document").select("id,storageKey,sha256,guestUploadPending,guestUploadCleanupClaimedAt,archivedAt,purgeRequestedAt,createdAt").eq("id",id).eq("organizationId",org).eq("maintenanceRequestId",requestId).is("personId",null).maybeSingle();
  let {data:doc,error}=await lookup();if(error)throw error;
  if(doc&&!doc.guestUploadPending){if(doc.storageKey!==storageKey||doc.sha256!==image.digest||doc.archivedAt||doc.purgeRequestedAt)throw Error("Guest image unavailable");continue;}
  if(["CLOSED","REJECTED"].includes(request.status)||Date.now()-timestamp(request.createdAt)>=23*HOUR)throw Error("Guest upload expired");
  if(!doc){
   // A hidden durable reservation precedes permanent bytes. Cleanup can find
   // abandoned uploads without guessing whether an insert was committed.
   const reservation=await admin.from("Document").upsert({id,organizationId:org,brandId:brand.id,type:"OTHER",title:"Bild till felanmälan",fileName:image.name,mimeType:"image/jpeg",sizeBytes:image.bytes.length,storageKey,storageBucket:BUCKET,sha256:image.digest,maintenanceRequestId:requestId,propertyId:request.propertyId??null,unitId:request.unitId??null,personId:null,uploadedByUserId:null,archivedAt:new Date().toISOString(),guestUploadPending:true},{onConflict:"id",ignoreDuplicates:true});
   if(reservation.error)throw reservation.error;
   const observed=await lookup();if(observed.error||!observed.data)throw Error("Guest image reservation missing");doc=observed.data;
  }
  if(doc.storageKey!==storageKey||doc.sha256!==image.digest||doc.guestUploadCleanupClaimedAt||doc.purgeRequestedAt)throw Error("Guest image conflict");
  if(!doc.guestUploadPending){if(doc.archivedAt)throw Error("Guest image archived");continue;}
  if(Date.now()-timestamp(doc.createdAt)>=23*HOUR)throw Error("Guest upload expired");
  const saved=await storage.upload(storageKey,image.bytes,{contentType:"image/jpeg",upsert:false});
  if(saved.error){const existing=await storage.download(storageKey);if(existing.error||!existing.data||digest(Buffer.from(await existing.data.arrayBuffer()))!==image.digest)throw Error("Guest image storage failed");}
  const final=await admin.from("Document").update({guestUploadPending:false,archivedAt:null}).eq("id",id).eq("organizationId",org).eq("maintenanceRequestId",requestId).eq("sha256",image.digest).eq("guestUploadPending",true).is("guestUploadCleanupClaimedAt",null).is("purgeRequestedAt",null).select("id").maybeSingle();
  if(final.error||!final.data){const observed=await lookup();if(observed.error||!observed.data||observed.data.guestUploadPending||observed.data.archivedAt||observed.data.sha256!==image.digest)throw Error("Guest image receipt missing");}
 }
}

export async function cleanupGuestMaintenanceImages(){
 const admin=createAdminClient();
 const {data,error}=await admin.from("Document").select("id,organizationId,maintenanceRequestId,storageKey").eq("guestUploadPending",true).lt("createdAt",new Date(Date.now()-24*HOUR).toISOString()).order("createdAt").limit(30);
 if(error)throw error;
 let removed=0;
 for(const doc of data??[]){
  if(!doc.maintenanceRequestId||!doc.id.startsWith(`${doc.maintenanceRequestId}-guest-image-`)||!doc.storageKey.startsWith(`${doc.organizationId}/guest/${doc.maintenanceRequestId}/`)||doc.storageKey.split("/").length!==4)throw Error("Invalid guest cleanup target");
  const claim=await admin.from("Document").update({guestUploadCleanupClaimedAt:new Date().toISOString()}).eq("id",doc.id).eq("organizationId",doc.organizationId).eq("guestUploadPending",true).lt("createdAt",new Date(Date.now()-24*HOUR).toISOString()).select("id").maybeSingle();
  if(claim.error)throw claim.error;if(!claim.data)continue;
  const deletion=await admin.storage.from(BUCKET).remove([doc.storageKey]);if(deletion.error)throw deletion.error;
  const row=await admin.from("Document").delete().eq("id",doc.id).eq("organizationId",doc.organizationId).eq("guestUploadPending",true);if(row.error)throw row.error;removed++;
 }
 return {removed};
}
