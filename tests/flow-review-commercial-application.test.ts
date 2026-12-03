import { randomUUID } from "node:crypto";
import {beforeEach,describe,it,expect,vi} from "vitest";
const m=vi.hoisted(()=>({submit:vi.fn(),lookup:vi.fn(),filters:[] as Array<[string,unknown]>}));
vi.mock("@/lib/auth", () => ({
  getCurrentUserSession: async () => ({ status: "authenticated", user: { organizationId: "org", personId: "person" } }),
}));
vi.mock("@/lib/services/applications",()=>({submitApplication:m.submit}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>({from:()=>{const q={select:()=>q,eq:(key:string,value:unknown)=>{m.filters.push([key,value]);return q;},maybeSingle:m.lookup};return q;}})}));
vi.mock("next/navigation",()=>({redirect:(url:string)=>{throw Error(url);}}));
import {submitCommercialApplicationAction} from "@/app/(public)/annons/[slug]/ansok/actions";
function form(){const f=new FormData();for(const [k,v] of Object.entries({listingId:"listing",slug:"lokal",idempotencyKey:randomUUID(),businessName:"Test AB",businessNumber:"556000-0000",intendedUse:"Lokal för verksamheten",consent:"1",employment:"student",monthlyIncome:"5000",isInternalTransfer:"1"}))f.set(k,v);return f;}
beforeEach(()=>{m.submit.mockReset();m.lookup.mockReset();m.filters.length=0;m.lookup.mockResolvedValue({data:{id:"listing",category:"COMMERCIAL"},error:null});m.submit.mockResolvedValue({applicationId:"application"});});
describe("commercial intake",()=>{
 it("uses verified category and scope, and does not store irrelevant private or internal-transfer answers",async()=>{await expect(submitCommercialApplicationAction({status:"idle"},form())).rejects.toThrow("skickad=application");expect(m.filters).toEqual([["organizationId","org"],["id","listing"],["slug","lokal"]]);expect(m.submit).toHaveBeenCalledWith("org",expect.objectContaining({personId:"person",isInternalTransfer:false,message:expect.stringContaining("Verksamhet: Test AB")}));const input=m.submit.mock.calls[0][1];expect(input.employment).toBeUndefined();expect(input.monthlyIncome).toBeUndefined();});
 it("rejects a residential listing",async()=>{m.lookup.mockResolvedValue({data:{id:"listing",category:"RENTAL"},error:null});expect(await submitCommercialApplicationAction({status:"idle"},form())).toMatchObject({status:"error"});expect(m.submit).not.toHaveBeenCalled();});
 it("requires a real intended use",async()=>{const f=form();f.set("intendedUse","");expect(await submitCommercialApplicationAction({status:"idle"},f)).toMatchObject({status:"error",fieldErrors:{intendedUse:expect.any(String)}});expect(m.lookup).not.toHaveBeenCalled();});
});
