import "server-only";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { readAllRelationRows, RELATION_PAGE_SIZE } from "@/lib/repositories/relation-pagination";

export async function getGuestLocationChoices(requestId:string){
 const user=await getCurrentUser();
 if(!user?.organizationId||!hasPermission(user.permissions,"maintenance","update"))return null;
 const admin=createAdminClient();
 const org=user.organizationId;
 const guest=await admin.from("PublicIntake").select("brandId").eq("organizationId",org).eq("kind","maintenance").eq("maintenanceRequestId",requestId).maybeSingle();
 if(guest.error)throw Error("Gästärendets fastigheter kunde inte läsas.");
 if(!guest.data)return null;
 const properties=await readAllRelationRows(after=>{
   let q=admin.from("Property").select("id,name,address,city").eq("organizationId",org).eq("brandId",guest.data!.brandId).in("status",["ACTIVE","UNDER_RENOVATION"]).order("id").limit(RELATION_PAGE_SIZE);
   if(after)q=q.gt("id",after);
   return q;
 });
 if(properties.error)throw Error("Fastigheterna kunde inte läsas.");
 const propertyRows=properties.data??[];
 const units:Array<{id:string;propertyId:string;label:string}>=[];
 for(let offset=0;offset<propertyRows.length;offset+=100){
   const ids=propertyRows.slice(offset,offset+100).map(p=>p.id);
   const result=await readAllRelationRows(after=>{
      let q=admin.from("Unit").select("id,propertyId,unitNumber,apartmentNumber,address,city").eq("organizationId",org).in("propertyId",ids).neq("status","ARCHIVED").in("type",["APARTMENT","STUDENT","SHORT_TERM","COMMERCIAL","OFFICE","RETAIL","WAREHOUSE"]).order("id").limit(RELATION_PAGE_SIZE);
      if(after)q=q.gt("id",after);
      return q;
   });
   if(result.error)throw Error("Objekten kunde inte läsas.");
   units.push(...(result.data??[]).map(u=>({id:String(u.id),propertyId:String(u.propertyId),label:[u.address,u.city,u.apartmentNumber||u.unitNumber].filter(Boolean).join(" · ")})));
 }
 return {properties:propertyRows.map(p=>({id:String(p.id),label:[p.name,p.address,p.city].filter(Boolean).join(" · ")})).sort((a,b)=>a.label.localeCompare(b.label,"sv")),units:units.sort((a,b)=>a.label.localeCompare(b.label,"sv"))};
}
