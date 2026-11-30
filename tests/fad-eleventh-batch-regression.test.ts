import { readFileSync } from "node:fs";

import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { bindExternalContractReference, findActiveContractsForPerson, queueSyncReviewRecord, refreshMappedCustomerReference } from "@/lib/repositories/integration-records";
import { listApiTenants } from "@/lib/repositories/external-api-records";
import { parsePagination } from "@/lib/api/helpers";
import { viewingBookingAction } from "@/app/(portal)/mina-sidor/visningar/actions";
import { cancelRequestedTerminationAction } from "@/app/admin/move-workflow-actions";
import { terminationStatusLabel } from "@/lib/contract-presentation";

const mocks=vi.hoisted(()=>({from:vi.fn(),rpc:vi.fn(),revalidate:vi.fn()}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>mocks}));
vi.mock("@/lib/supabase/server",()=>({createServerSupabaseClient:async()=>mocks}));
vi.mock("@/lib/auth",()=>({getCurrentUser:async()=>({personId:"person",organizationId:"org"}),requireStaff:async()=>({}),requirePermission:async()=>({})}));
vi.mock("next/cache",()=>({revalidatePath:mocks.revalidate}));
beforeEach(()=>vi.resetAllMocks());

function query(result:unknown){
 const q={upsert:vi.fn().mockReturnThis(),update:vi.fn().mockReturnThis(),select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),is:vi.fn().mockReturnThis(),lte:vi.fn().mockReturnThis(),or:vi.fn().mockReturnThis(),in:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),range:vi.fn().mockResolvedValue(result),limit:vi.fn().mockResolvedValue(result),maybeSingle:vi.fn().mockResolvedValue(result),then:(resolve:(value:unknown)=>unknown)=>Promise.resolve(result).then(resolve)};
 return q;
}
const identity={organizationId:"org",externalSystem:"system",externalId:"ext",contractId:"contract"};
describe("FAD-197/208 external references",()=>{
 it("binds only an unbound identity and refuses to replace a different contract",async()=>{
  const inserted=query({data:null,error:null}),adopted=query({data:null,error:null}),existing=query({data:{contractId:"other"},error:null});
  mocks.from.mockReturnValueOnce(inserted).mockReturnValueOnce(adopted).mockReturnValueOnce(existing);
  expect(await bindExternalContractReference(identity)).toBe(false);
  expect(inserted.upsert).toHaveBeenCalledWith(expect.objectContaining(identity),{onConflict:"organizationId,externalSystem,entityType,externalId",ignoreDuplicates:true});
  expect(adopted.is).toHaveBeenCalledWith("contractId",null);
  expect(adopted.eq.mock.calls).toEqual([["organizationId","org"],["externalSystem","system"],["entityType","contract"],["externalId","ext"]]);
 });
 it("accepts a repeated identical binding without replacing the existing row",async()=>{
  mocks.from.mockReturnValueOnce(query({data:null,error:null})).mockReturnValueOnce(query({data:null,error:null})).mockReturnValueOnce(query({data:{contractId:"contract"},error:null}));
  expect(await bindExternalContractReference(identity)).toBe(true);
 });
 it("requires a matching pending review receipt",async()=>{
  const input={organizationId:"org",externalSystem:"system",externalId:"ext",entityType:"contract",payload:{},reason:"test"};
  mocks.rpc.mockResolvedValueOnce({data:null,error:null}).mockResolvedValueOnce({data:{...input,id:"review",status:"PENDING",organizationId:"other"},error:null}).mockResolvedValueOnce({data:{...input,id:"review",status:"PENDING"},error:null});
  await expect(queueSyncReviewRecord(input)).rejects.toThrow("verifierbar kvittens");
  await expect(queueSyncReviewRecord(input)).rejects.toThrow("verifierbar kvittens");
  await expect(queueSyncReviewRecord(input)).resolves.toMatchObject({id:"review",status:"PENDING"});
 });
 it("refreshes telemetry only, with the original identity as a write condition",async()=>{
  const q=query({data:{id:"ref",personId:"person"},error:null});mocks.from.mockReturnValue(q);
  expect(await refreshMappedCustomerReference({organizationId:"org",externalSystem:"system",externalId:"ext",personId:"person"})).toBe(true);
  expect(q.update).toHaveBeenCalledWith({syncStatus:"synced",lastSyncedAt:expect.any(String)});
  expect(q.eq).toHaveBeenCalledWith("personId","person");
  expect(q.eq).toHaveBeenCalledWith("organizationId","org");
 });
});
it("FAD-198: filters active contracts by period before the two-candidate limit",async()=>{
 const q=query({data:[{id:"one"},{id:"two"}],error:null});mocks.from.mockReturnValue(q);
 expect(await findActiveContractsForPerson("org","person","2026-11-30")).toHaveLength(2);
 expect(q.eq).toHaveBeenCalledWith("organizationId","org");
 expect(q.eq).toHaveBeenCalledWith("status","ACTIVE");
 expect(q.lte).toHaveBeenCalledWith("startDate","2026-11-30T23:59:59.999999Z");
 expect(q.or).toHaveBeenCalledWith("endDate.is.null,endDate.gte.2026-11-30T00:00:00Z");
 expect(q.in).toHaveBeenCalledWith("ContractParty.role",["TENANT","CO_TENANT"]);
 expect(q.limit).toHaveBeenCalledWith(2);
 await expect(findActiveContractsForPerson("org","person","2026-02-31")).rejects.toThrow("ogiltigt");
});
it("FAD-075: out-of-range tenant pages retain an exact scoped total",async()=>{
 const page=query({data:null,error:{code:"PGRST103"},count:null}),head=query({data:null,error:null,count:321});
 mocks.from.mockReturnValueOnce(page).mockReturnValueOnce(head);
 expect(await listApiTenants({organizationId:"org",skip:500,take:25,activeOnly:true})).toEqual({items:[],total:321});
 for(const q of [page,head])expect(q.eq.mock.calls).toEqual([["organizationId","org"],["hasActiveContract",true]]);
 expect(head.select).toHaveBeenCalledWith(expect.any(String),{count:"exact",head:true});
 expect(page.range).toHaveBeenCalledWith(500,524);
});
it.each(["page=0","page=1.5","page=1e2","page=abc","page=2147483648","per_page=0","per_page=-5","per_page=9007199254740992"])("FAD-075: rejects unsafe pagination %s",(q)=>{
 expect(()=>parsePagination(new NextRequest("https://example.invalid/api?"+q))).toThrow();
});
it("FAD-075: normal pagination retains the documented cap",()=>{
 expect(parsePagination(new NextRequest("https://example.invalid/api?page=2&per_page=500"))).toEqual({page:2,perPage:100,skip:100,take:100});
});
it("FAD-212: booking and cancellation success require matching database receipts",async()=>{
 const form=new FormData();form.set("intent","book");form.set("id","viewing");
 mocks.rpc.mockResolvedValueOnce({data:null,error:null}).mockResolvedValueOnce({data:{bookingId:"booking",status:"WAITLISTED"},error:null}).mockResolvedValueOnce({data:{bookingId:"other",status:"CANCELLED"},error:null}).mockResolvedValueOnce({data:{bookingId:"booking",status:"CANCELLED"},error:null});
 expect(await viewingBookingAction({status:"idle"},form)).toMatchObject({status:"error"});
 expect(mocks.revalidate).not.toHaveBeenCalled();
 expect(await viewingBookingAction({status:"idle"},form)).toMatchObject({status:"success",message:expect.stringContaining("väntelistan")});
 form.set("intent","cancel");form.set("id","booking");
 expect(await viewingBookingAction({status:"idle"},form)).toMatchObject({status:"error"});
 expect(await viewingBookingAction({status:"idle"},form)).toMatchObject({status:"success"});
 expect(mocks.rpc).toHaveBeenLastCalledWith("cancel_viewing_booking",{p_booking_id:"booking",p_person_id:"person"});
});
it("FAD-215: every termination lifecycle has a distinct shared label",()=>{
 expect(["REQUESTED","CONFIRMED","INSPECTION_BOOKED","COMPLETED","CANCELLED"].map(terminationStatusLabel)).toEqual(["Begärd – väntar på bekräftelse","Bekräftad","Besiktning bokad","Slutförd","Återtagen"]);
 expect(terminationStatusLabel("__proto__")).toContain("Okänd status");
});
it("FAD-216: no success for a missing or mismatched cancellation receipt",async()=>{
 const form=new FormData();form.set("id","term");form.set("version","4");form.set("reason","test");form.set("confirm","1");
 mocks.rpc.mockResolvedValueOnce({data:null,error:null}).mockResolvedValueOnce({data:{terminationId:"other",status:"CANCELLED"},error:null}).mockResolvedValueOnce({data:{terminationId:"term",status:"CANCELLED"},error:null});
 expect(await cancelRequestedTerminationAction({status:"idle"},form)).toMatchObject({status:"error"});
 expect(await cancelRequestedTerminationAction({status:"idle"},form)).toMatchObject({status:"error"});
 expect(mocks.revalidate).not.toHaveBeenCalled();
 expect(await cancelRequestedTerminationAction({status:"idle"},form)).toMatchObject({status:"success"});
 expect(mocks.rpc).toHaveBeenLastCalledWith("cancel_requested_contract_termination",{p_termination_id:"term",p_expected_version:4,p_reason:"test"});
});

it("FAD-235: the removal confirmation is sent by the media dialog and checked before any delete",()=>{
 const source=(p:string)=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
 const action=source("src/app/admin/actions.ts").split("export async function deleteListingMediaAction")[1].split("export async function")[0];
 expect(action.indexOf('formData.get("confirmMediaRemoval") !== "1"')).toBeGreaterThan(-1);
 expect(action.indexOf('formData.get("confirmMediaRemoval")')).toBeLessThan(action.indexOf("await deleteUnitMedia"));
 const manager=source("src/components/admin/ListingMediaManager.tsx");
 expect(manager).toContain('confirmMediaRemoval: "1"');
 expect(manager).toContain("DangerActionForm");
});
