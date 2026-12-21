import {it,expect,vi,beforeEach,afterEach} from "vitest";
import sharp from "sharp";
import {createHash,randomUUID} from "node:crypto";
import {prepareListingMediaUploads,readStagedListingMedia} from "@/lib/repositories/listing-media-staging";
import {uploadListingMedia} from "@/lib/repositories/listing-media";
import {validateListingImage,listingImageVariant,publishedPhoto} from "@/lib/listing-image-variants";
import {prepareMaintenanceUploads,finalizeMaintenanceUploads} from "@/lib/repositories/maintenance-files";
import {prepareWorkOrderPhotos,finalizeWorkOrderPhotos} from "@/lib/repositories/work-order-photos";
import {updatePropertyAction} from "@/app/admin/listing-edit-actions";
import {GET} from "@/app/api/media/annons/[id]/route";
import {GET as getProperty} from "@/app/api/media/fastighet/[id]/[token]/route";
import {preparePropertyPhoto} from "@/lib/listing-file-conversion";

const t=vi.hoisted(()=>({client:{} as any,property:""}));
vi.mock("@/lib/auth",()=>({getCurrentUser:async()=>({organizationId:"org",id:"x",supplierId:"s",roleSlugs:["contractor"]}),requirePermission:async()=>({organizationId:"org",id:"x"})}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>t.client}));
vi.mock("@/lib/supabase/env",()=>({getSupabaseSecretKey:()=>"synthetic-local-only"}));
vi.mock("@/lib/permissions",()=>({hasPermission:()=>false}));
vi.mock("@/lib/branding",()=>({getBranding:()=>({brandSlug:"test"})}));
vi.mock("@/lib/repositories/operational-property",()=>({}));
vi.mock("@/lib/repositories/public-catalog",()=>({getPublicProperty:async()=>({photoUrl:t.property})}));
vi.mock("next/cache",()=>({revalidatePath:()=>{}}));
const blobs=new Map<string,Blob>(),created:string[]=[];
let rejectDocument=false,order="DONE",previous="";
const tiny=()=>sharp({create:{width:12,height:10,channels:3,background:"navy"}}).png().toBuffer();
const updatedAt="2026-12-01T10:00:00";
beforeEach(()=>{
 blobs.clear();created.length=0;rejectDocument=false;order="DONE";previous="";t.property="";
 const rows:any={Unit:{id:'u'},Supplier:{id:'s'},WorkOrder:{id:'w',supplierId:'s'},MaintenanceRequest:{id:'r',propertyId:'p',unitId:'u'},Property:{id:'p',updatedAt},published_listing_catalog:{id:'l'}};
 t.client={from:(table:string)=>{
  let insert=false;
  const chain:any={select:()=>chain,eq:()=>chain,limit:()=>chain,is:()=>chain,insert:async()=>({}),upsert:()=>{insert=true;return chain},data:[],
    maybeSingle:async()=>{
     if(table==="WorkOrder")return {data:{...rows.WorkOrder,status:order}};
     if(table==="Document" && insert)return rejectDocument?{error:{code:"mock"}}:{data:{id:"doc"}};
     if(table==="Document" && previous)return {data:{id:previous}};
     if(table==="UnitMedia" && created.length && !insert && reading)return {data:{unitId:"u",storageKey:created[0]}};
     return {data:rows[table]??null};
    }};
  return chain;
 },rpc:async(name:string,args:any)=>{
   if(name==="edit_listing_record_versioned"){t.property=args.p_values.photoUrl;return {data:{updatedAt}}}
   if(name==="append_listing_media")created.push(args.p_storage_key);
   if(name==="register_contractor_work_order_photo")return rejectDocument?{error:{code:"PT409"}}:{data:previous||args.p_document_id};
   return {data:true};
 },storage:{from:(bucket:string)=>({
   createSignedUploadUrl:async()=>({data:{token:"dummy"}}),createSignedUrl:async()=>({data:{signedUrl:"https://test.invalid/original"}}),
   download:async(path:string)=>({data:blobs.get(bucket+"/"+path)}),
   upload:async(path:string,buf:Buffer,options:any)=>{blobs.set(bucket+"/"+path,new Blob([new Uint8Array(buf)],{type:options.contentType}));return {}},
   remove:async(paths:string[])=>{paths.forEach(p=>blobs.delete(bucket+"/"+p));return {}}
 })}};
 reading=false;
});
let reading=false;
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks()});
const asBlob=(b:Buffer)=>new Blob([new Uint8Array(b)],{type:"image/png"});
const meta=(b:Buffer)=>({name:"foto.png",type:"image/png" as const,size:b.length,sha256:createHash("sha256").update(b).digest("hex"),id:randomUUID()});
async function listing(b:Buffer,n=1){
 const ctx={organizationId:"org",userId:"x",unitId:"u"};
 const grants=await prepareListingMediaUploads(ctx,Array.from({length:n},()=>({name:"foto.png",type:"image/png" as const,size:b.length,kind:"IMAGE" as const})));
 const form=new FormData();
 for(const g of grants){form.append("listingMediaTicket",g.ticket);blobs.set("listing-media-staging/"+g.path,asBlob(b))}
 return uploadListingMedia({...ctx,media:readStagedListingMedia(form,ctx)});
}
async function property(b:Buffer){
 const f=new FormData();
 for(const [k,v] of Object.entries({id:"p",expectedUpdatedAt:updatedAt,photoUrl:"",name:"Test",city:"Teststad",address:"Gatan 1",yearBuilt:"",designation:"",publiclyListed:"1"})) f.set(k,v);
 f.set("photoFile",new File([new Uint8Array(b)],"foto.png",{type:"image/png"}));
 return updatePropertyAction({status:"idle"},f);
}
async function work(b:Buffer,phase:"BEFORE"|"AFTER"="BEFORE"){
 const file=meta(b);
 const [grant]=await prepareWorkOrderPhotos("w",phase,[file]);
 blobs.set("maintenance-staging/"+grant!.path,asBlob(b));
 return {...await finalizeWorkOrderPhotos("w",[grant!.claim]),file};
}
async function attachment(b:Buffer){
 const scope={organizationId:"org",personId:"resident",requestId:"r",operationId:randomUUID()};
 const [g]=await prepareMaintenanceUploads(scope,[meta(b)]);
 blobs.set("maintenance-staging/"+g!.path,asBlob(b));
 return finalizeMaintenanceUploads({...scope,propertyId:"p",unitId:"u",uploadedByUserId:"x",claims:[g!.claim],requireRequestBinding:true});
}
it("F62 exported originals strip synthetic camera information; rendered variant strips it",async()=>{
 const b=await sharp(await tiny()).withExif({IFD0:{Artist:"LAB-ARTIST",Model:"LAB-CAMERA"}}).png().toBuffer();
 const r=await listing(b);expect(r.uploaded).toBe(1);reading=true;
 vi.stubGlobal("fetch",async()=>new Response(blobs.get("listing-media/"+created[0])));
 const response=await GET(new Request("https://test.invalid/image"),{params:Promise.resolve({id:r.uploadedIds[0]})});
 expect(response.status).toBe(200);
 expect((await sharp(Buffer.from(await response.arrayBuffer())).metadata()).exif).toBeUndefined();
 expect((await sharp(await listingImageVariant("lab",320,async()=>b)).metadata()).exif).toBeUndefined();
 expect((await property(b)).status).toBe("success");
 const original=await getProperty(new Request("https://test.invalid/photo"),{params:Promise.resolve({id:"p",token:t.property.split("/").pop()!})});
 expect(original.status).toBe(200);
 expect((await sharp(Buffer.from(await original.arrayBuffer())).metadata()).exif).toBeUndefined();
});
it("F63 a named empty photo is rejected on property save",async()=>{
 await expect(preparePropertyPhoto(new File([], "empty.png"))).rejects.toThrow(/tomt/);
 expect((await property(Buffer.alloc(0))).status).toBe("error");expect(t.property).toBe("");expect(blobs.size).toBe(0);
});
it("F65 a truncated photo is rejected before permanent upload",async()=>{
 const b=(await tiny()).subarray(0,24);
 expect(await validateListingImage(b)).toBe(false);expect((await listing(b)).uploaded).toBe(0);
 expect((await work(b)).savedIds.length).toBe(0);
 expect((await attachment(b)).uploaded).toBe(0);
 expect([...blobs.keys()].some(k=>k.startsWith("maintenance-files/"))).toBe(false);
});
it("F65 valid work and maintenance photos still register", async()=>{
 const b=await tiny();
 expect((await work(b)).savedIds.length).toBe(1);
 expect((await attachment(b)).uploaded).toBe(1);
});

it.each(["png","webp","avif","jpeg"] as const)("F62 applies rotation and removes metadata for %s", async format => {
  const img = sharp({create:{width:30,height:20,channels:4,background:{r:20,g:100,b:180,alpha:0.6}}});
  const encoded = await img.toFormat(format).withMetadata({orientation:6}).withXmp("<x:xmpmeta xmlns:x='adobe:ns:meta/'/>").toBuffer();
  const result = await publishedPhoto(encoded, "image/"+format);
  const metadata = await sharp(result).metadata();
  expect(metadata.width).toBe(20);
  expect(metadata.height).toBe(30);
  expect(metadata.exif).toBeUndefined();
  expect(metadata.xmp).toBeUndefined();
  if (format !== "jpeg") expect(metadata.hasAlpha).toBe(true);
});
