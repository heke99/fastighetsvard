"use server";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
export async function updateInterest(form:FormData){
  const user=await getCurrentUser();
  if(!user?.organizationId||!hasPermission(user.permissions,"applications","update"))throw new Error("Behörighet saknas.");
  const parsed=z.object({id:z.string().uuid(),version:z.string().max(80),status:z.enum(["NEW","CONTACTED","VIEWING","ARCHIVED"]),note:z.string().max(4000)}).safeParse(Object.fromEntries(form));
  if(!parsed.success) return { result:"invalid" } as const;
  const {id,version,status,note}=parsed.data;
  const {data,error}=await (await createServerSupabaseClient()).from("PublicIntake").update({status,note,updatedAt:new Date().toISOString()}).eq("id",id).eq("organizationId",user.organizationId).eq("kind","interest").eq("updatedAt",version).select("id,updatedAt").maybeSingle();
  if(error) return { result:"error" } as const;
  if(!data) {
    if (!hasPermission(user.permissions,"applications","read")) return { result:"error" } as const;
    const latest = await (await createServerSupabaseClient()).from("PublicIntake")
      .select("status,note,updatedAt").eq("id",id).eq("organizationId",user.organizationId)
      .eq("kind","interest").maybeSingle();
    if(latest.error || !latest.data) return { result:"error" } as const;
    return { result:"conflict", latest: latest.data } as const;
  }
  revalidatePath("/admin/intresseanmalningar");
  return { result:"saved", version:data.updatedAt } as const;
}
