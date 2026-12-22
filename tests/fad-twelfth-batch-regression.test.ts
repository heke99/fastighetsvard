import { readFileSync } from "node:fs";
import { beforeEach,expect,it,vi } from "vitest";
import { submitRentalApplication,sendRentalOffer,claimInvitation,InvitationClaimRejected,confirmSigningChallengeDelivery } from "@/lib/repositories/rental-operations";
import { createWorkOrderCommand,changeWorkOrderStatusCommand } from "@/lib/repositories/maintenance-operations";
import { claimInboundAccountingWebhooks } from "@/lib/repositories/inbound-webhook-records";
import { createPropertyRecord } from "@/lib/repositories/admin-operations";
import { listUnitMedia } from "@/lib/repositories/media-operations";
import { getInvitationPreview,getInvitationClaimDetails } from "@/lib/repositories/account-lookups";
import { createInvitationRecord,tenantImportJobCommand } from "@/lib/repositories/tenant-import-records";
import { runMoveWorkflowAction } from "@/app/admin/move-workflow-actions";
import { purgeMaintenanceDocument,purgeRetiredWebhookPayloads } from "@/app/admin/hyresgaster/gallring/actions";
import { moveChecklists } from "@/lib/move-checklists";

const mocks=vi.hoisted(()=>({rpc:vi.fn(),from:vi.fn(),remove:vi.fn(),revalidate:vi.fn(),storage:{from:vi.fn()}}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>mocks}));
vi.mock("@/lib/supabase/server",()=>({createServerSupabaseClient:async()=>mocks}));
vi.mock("@/lib/auth",()=>({getCurrentUser:async()=>({id:"staff",organizationId:"org",roleSlugs:["superadmin"],permissions:["*"]}),requireStaff:async()=>({}),requirePermission:async()=>({})}));
vi.mock("next/cache",()=>({revalidatePath:mocks.revalidate}));
beforeEach(()=>vi.resetAllMocks());
const source=(p:string)=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const ok=(data:unknown)=>({data,error:null});
const form=(values:Record<string,string>)=>{const f=new FormData();for(const [k,v] of Object.entries(values))f.set(k,v);return f;};
function query(data:unknown) {
 return {select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),is:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),limit:vi.fn().mockReturnThis(),gt:vi.fn().mockReturnThis(),maybeSingle:vi.fn().mockResolvedValue(ok(data)),then:(resolve:(value:unknown)=>unknown)=>Promise.resolve(ok(data)).then(resolve)};
}

it("FAD-004: page and photo smoke probes are bounded and reject redirects or partial responses",()=>{
 const smoke=source("scripts/e2e-smoke.mjs");
 expect(smoke.match(/redirect: "manual", signal: AbortSignal.timeout\(15000\)/g)).toHaveLength(2);
 expect(smoke.match(/response.status !== 200/g)).toHaveLength(2);
 expect(smoke).toContain("if (failed) process.exit(1)");
});
it("FAD-013: missing or malformed queue reservations fail instead of acknowledging an empty queue",async()=>{
 const job={id:"event",organizationId:"org",provider:"mock",leaseId:"lease",payload:{type:"invoice.sent",data:{}}};
 mocks.rpc.mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(ok([{...job,leaseId:""}])).mockResolvedValueOnce(ok([])).mockResolvedValueOnce(ok([job]));
 await expect(claimInboundAccountingWebhooks(null,3)).rejects.toThrow("verifierbar reservation");
 await expect(claimInboundAccountingWebhooks(null,3)).rejects.toThrow("verifierbar reservation");
 await expect(claimInboundAccountingWebhooks(null,3)).resolves.toEqual([]);
 await expect(claimInboundAccountingWebhooks("event",1)).resolves.toEqual([job]);
 expect(mocks.rpc).toHaveBeenLastCalledWith("claim_inbound_accounting_webhooks",{p_event_row_id:"event",p_limit:1});
});
it("FAD-016: sending the next offer requires an exact sent receipt and future deadline",async()=>{
 const expiresAt=new Date(Date.now()+3600000);
 const input={applicationId:"application",expiresAt,expectedApplicationVersion:4,reviewedTerms:{rent:"7200",deposit:"0",noticePeriodMonths:2,startsAt:"2026-12-01T00:00:00"}};
 await expect(sendRentalOffer({...input,expiresAt:new Date(0)})).rejects.toThrow("framtiden");
 expect(mocks.rpc).not.toHaveBeenCalled();
 mocks.rpc.mockResolvedValueOnce(ok({offerId:"offer",applicationId:"other",status:"SENT",expiresAt:expiresAt.toISOString()}))
 .mockResolvedValueOnce(ok({offerId:"offer",applicationId:"application",status:"SENT",expiresAt:expiresAt.toISOString().replace("Z","")}));
 await expect(sendRentalOffer(input)).rejects.toThrow("kunde inte bekräftas");
 await expect(sendRentalOffer(input)).resolves.toMatchObject({offerId:"offer",status:"SENT"});
 expect(mocks.rpc).toHaveBeenLastCalledWith("send_reviewed_rental_offer",expect.objectContaining({p_expected_application_version:4,p_expected_rent:"7200",p_expected_deposit:"0",p_expected_notice_period_months:2,p_expected_starts_at:"2026-12-01T00:00:00"}));
});
it("FAD-043: only an explicit known rejection may trigger account cleanup",async()=>{
 const input={tokenHash:"hash",authUserId:"auth"};
 for(const data of [null,{}, {ok:false}, {ok:"false"}, {ok:false,error:"unexpected"}]){
  mocks.rpc.mockResolvedValueOnce(ok(data));
  const error=await claimInvitation(input).catch(e=>e);
  expect(error).toBeInstanceOf(Error);expect(error).not.toBeInstanceOf(InvitationClaimRejected);
 }
 mocks.rpc.mockResolvedValueOnce(ok({ok:false,error:"invitation_revoked"}));
 await expect(claimInvitation(input)).rejects.toBeInstanceOf(InvitationClaimRejected);
 mocks.rpc.mockResolvedValueOnce(ok({ok:true,userId:"user",personId:"person",organizationId:"org",invitationId:"invite"}));
 await expect(claimInvitation(input)).resolves.toEqual({userId:"user",personId:"person",organizationId:"org",invitationId:"invite"});
});
it("FAD-063: assignment from a request requires a saved order number before success",async()=>{
 const input={organizationId:"org",requestId:"request",title:"Test",description:"Test"};
 mocks.rpc.mockResolvedValueOnce(ok({id:"order",status:"CREATED"})).mockResolvedValueOnce(ok({id:"order",orderNumber:1,status:"CREATED",maintenanceStatusChanged:true}));
 await expect(createWorkOrderCommand(input)).rejects.toThrow("kunde inte bekräftas");
 await expect(createWorkOrderCommand(input)).resolves.toMatchObject({id:"order",orderNumber:1,maintenanceStatusChanged:true});
 expect(mocks.rpc).toHaveBeenLastCalledWith("assign_maintenance_work_order",expect.objectContaining({p_request_id:"request",p_organization_id:"org"}));
});
it("FAD-064: a status update preserves only the exact order and its linked maintenance receipt",async()=>{
 const input={organizationId:"org",workOrderId:"order",expectedStatus:"IN_PROGRESS" as const,toStatus:"DONE" as const,supplierId:"supplier"};
 mocks.rpc.mockResolvedValueOnce(ok({id:"other",status:"DONE",maintenanceRequestId:"request"})).mockResolvedValueOnce(ok({id:"order",status:"DONE",maintenanceRequestId:"request",maintenanceStatus:"DONE"}));
 await expect(changeWorkOrderStatusCommand(input)).rejects.toThrow("kunde inte bekräftas");
 await expect(changeWorkOrderStatusCommand(input)).resolves.toMatchObject({id:"order",status:"DONE",maintenanceRequestId:"request",maintenanceStatus:"DONE"});
 expect(mocks.rpc).toHaveBeenLastCalledWith("change_work_order_status",expect.objectContaining({p_supplier_id:"supplier",p_expected_status:"IN_PROGRESS",p_to_status:"DONE"}));
});
it("FAD-065: missing, invalid and past booking times fail before a database mutation",async()=>{
 const input={organizationId:"org",workOrderId:"order",expectedStatus:"ACCEPTED" as const,toStatus:"BOOKED" as const};
 for(const scheduledAt of [undefined,new Date("bad"),new Date(0)])await expect(changeWorkOrderStatusCommand({...input,scheduledAt})).rejects.toThrow("datum och tid");
 expect(mocks.rpc).not.toHaveBeenCalled();
 mocks.rpc.mockResolvedValueOnce(ok({id:"order",status:"BOOKED"}));
 await expect(changeWorkOrderStatusCommand({...input,scheduledAt:new Date(Date.now()+3600000)})).resolves.toMatchObject({status:"BOOKED"});
});
it("FAD-068: all media rows participate in the editor order even beyond a server cap",async()=>{
 const rows=Array.from({length:203},(_,i)=>({id:String(i).padStart(4,"0"),unitId:"unit",kind:i===202?"IMAGE":"FLOOR_PLAN",url:"/media/"+i,caption:null,storageKey:null,sortOrder:202-i,createdAt:"2026-11-30T00:00:00Z"}));
 const parent=query({id:"unit"});
 const pages=[query(rows.slice(0,100)),query(rows.slice(100,200)),query(rows.slice(200)),query([])];
 mocks.from.mockReturnValueOnce(parent);for(const q of pages)mocks.from.mockReturnValueOnce(q);
 const result=await listUnitMedia({organizationId:"org",unitId:"unit"});
 expect(result).toHaveLength(203);expect(result[0].id).toBe("0202");expect(result[202].id).toBe("0000");
 expect(parent.eq).toHaveBeenCalledWith("organizationId","org");
 expect(pages[1].gt).toHaveBeenCalledWith("id","0099");
 expect(pages[3].gt).toHaveBeenCalledWith("id","0202");
});
it("FAD-080: invitation lookup rejects expired, revoked or changed recipient identity before account creation",async()=>{
 const invite={id:"invitation",personId:"person",organizationId:"org",email:"old@example.invalid",acceptedAt:null,expiresAt:"2099-01-01T00:00:00"};
 const invitation=query(invite),person=query({firstName:"Test",lastName:"User",email:"new@example.invalid"});
 mocks.from.mockReturnValueOnce(invitation).mockReturnValueOnce(person);
 await expect(getInvitationClaimDetails("hash")).resolves.toBeNull();
 expect(invitation.is).toHaveBeenCalledWith("revokedAt",null);
 expect(person.eq).toHaveBeenCalledWith("organizationId","org");
 mocks.from.mockReturnValueOnce(query({...invite,expiresAt:"not-a-date"}));
 await expect(getInvitationPreview("hash")).resolves.toBeNull();
 mocks.from.mockReturnValueOnce(query(invite)).mockReturnValueOnce(query({firstName:"Test",email:" OLD@EXAMPLE.INVALID "}));
 await expect(getInvitationPreview("hash")).resolves.toMatchObject({firstName:"Test",expiresAt:"2099-01-01T00:00:00.000Z"});
});
it("FAD-080: malformed replacement invitation cannot trigger an email for another person",async()=>{
 const input={organizationId:"org",personId:"person",tokenHash:"hash",expiresAt:new Date("2099-01-01T00:00:00Z")};
 mocks.rpc.mockResolvedValueOnce(ok({id:"invite",personId:"other",email:"test@example.invalid",expiresAt:"2099-01-01"})).mockResolvedValueOnce(ok({id:"invite",personId:"person",email:"test@example.invalid",expiresAt:"2099-01-01"}));
 await expect(createInvitationRecord(input)).rejects.toThrow("kunde inte bekräftas");
 await expect(createInvitationRecord(input)).resolves.toMatchObject({personId:"person"});
});
it("FAD-088: retention refuses impossible dates and noncanonical deletion totals",async()=>{
 expect(await purgeRetiredWebhookPayloads({status:"idle"},form({before:"2026-02-31",confirm:"1"}))).toMatchObject({status:"error"});
 expect(mocks.rpc).not.toHaveBeenCalled();
 const input=form({before:"2026-01-01",confirm:"1"});
 for(const n of [-1,501,0.5,null]){mocks.rpc.mockResolvedValueOnce(ok(n));expect(await purgeRetiredWebhookPayloads({status:"idle"},input)).toMatchObject({status:"error"});}
 mocks.rpc.mockResolvedValueOnce(ok(500));
 expect(await purgeRetiredWebhookPayloads({status:"idle"},input)).toMatchObject({status:"success",message:expect.stringContaining("Kör igen")});
 expect(mocks.revalidate).toHaveBeenCalledWith("/admin/hyresgaster/gallring");
});
it("FAD-114: an ambiguous delivery receipt never confirms replacement signing code",async()=>{
 for(const data of [null,false,"true",1,{}]){
  mocks.rpc.mockResolvedValueOnce(ok(data));
  await expect(confirmSigningChallengeDelivery("challenge")).rejects.toThrow("inaktuell");
 }
 mocks.rpc.mockResolvedValueOnce(ok(true));await expect(confirmSigningChallengeDelivery("challenge")).resolves.toBeUndefined();
});
it("FAD-129: completed move-in requires the exact durable completion receipt",async()=>{
 const data=form({id:"move",version:"2",intent:"move_in",...Object.fromEntries(Object.keys(moveChecklists.move_in).map(key=>[key,"1"]))});
 mocks.rpc.mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(ok({moveInId:"other",status:"COMPLETED"})).mockResolvedValueOnce(ok({moveInId:"move",status:"COMPLETED"}));
 expect(await runMoveWorkflowAction({status:"idle"},data)).toMatchObject({status:"error"});
 expect(await runMoveWorkflowAction({status:"idle"},data)).toMatchObject({status:"error"});
 expect(mocks.revalidate).not.toHaveBeenCalled();
 expect(await runMoveWorkflowAction({status:"idle"},data)).toMatchObject({status:"success"});
 expect(mocks.rpc).toHaveBeenLastCalledWith("run_admin_move_workflow",expect.objectContaining({p_intent:"move_in",p_entity_id:"move",p_version:2}));
});
it("FAD-132: new properties are internal unless an explicit boolean publication decision is supplied",async()=>{
 mocks.rpc.mockResolvedValue(ok({id:"property"}));
 for(const publiclyListed of [undefined,"true",1,false,true]){
  await createPropertyRecord({organizationId:"org",actorUserId:"staff",operationId:"12345678-1234-4234-8234-123456789abc",values:{name:"Test",publiclyListed}});
  expect(mocks.rpc).toHaveBeenLastCalledWith("create_admin_property_once",expect.objectContaining({p_values:{name:"Test",publiclyListed:publiclyListed===true}}));
 }
});

it("FAD-236: receipt must bind the saved snapshot to the submitted listing and transfer choice", async()=>{
 const input={listingId:"listing",personId:"person",payload:{isInternalTransfer:false},idempotencyKey:"key",requestHash:"hash"};
 const receipt={applicationId:"application",listingId:"listing",status:"SUBMITTED",snapshotHash:"a".repeat(64),isInternalTransfer:false};
 for (const bad of [null,{...receipt,applicationId:" "},{...receipt,listingId:"another"},{...receipt,status:"DRAFT"},{...receipt,snapshotHash:"missing"},{...receipt,isInternalTransfer:true}]) {
   mocks.rpc.mockResolvedValueOnce(ok(bad));
   await expect(submitRentalApplication(input)).rejects.toThrow("kvittens");
 }
 mocks.rpc.mockResolvedValueOnce(ok(receipt));
 await expect(submitRentalApplication(input)).resolves.toEqual(receipt);
});
it("FAD-217: purge never removes a foreign or ambiguous storage identity",async()=>{
 for(const key of ["other/person/request/file.png","org/person/../file.png","org/person/request/","org/person/request"]){
  mocks.rpc.mockResolvedValueOnce(ok(key));
  expect(await purgeMaintenanceDocument({status:"idle"},form({id:"document",confirm:"1"}))).toMatchObject({status:"error"});
 }
 expect(mocks.storage.from).not.toHaveBeenCalled();
 expect(mocks.rpc).toHaveBeenCalledTimes(4);
});
it("FAD-217: storage-response loss is reconciled only by the canonical finish command",async()=>{
 mocks.storage.from.mockReturnValue({remove:mocks.remove});
 mocks.remove.mockRejectedValueOnce(new Error("lost reply"));
 mocks.rpc.mockResolvedValueOnce(ok("org/person/request/file.png")).mockResolvedValueOnce({data:null,error:{message:"document_purge_not_ready"}});
 expect(await purgeMaintenanceDocument({status:"idle"},form({id:"document",confirm:"1"}))).toMatchObject({status:"error"});
 mocks.remove.mockResolvedValueOnce({error:null});
 mocks.rpc.mockResolvedValueOnce(ok("org/person/request/file.png")).mockResolvedValueOnce(ok("unexpected"));
 expect(await purgeMaintenanceDocument({status:"idle"},form({id:"document",confirm:"1"}))).toMatchObject({status:"error"});
 mocks.remove.mockRejectedValueOnce(new Error("lost reply"));
 mocks.rpc.mockResolvedValueOnce(ok("org/person/request/file.png")).mockResolvedValueOnce(ok(null));
 expect(await purgeMaintenanceDocument({status:"idle"},form({id:"document",confirm:"1"}))).toMatchObject({status:"success"});
});

it("FAD154: import resumption accepts only a consistent durable receipt for the requested job",async()=>{
 const input={organizationId:"org",actorUserId:"staff",command:"read" as const,jobId:"job"};
 const receipt={id:"job",status:"RUNNING",totalRows:2,processedRows:1,successRows:1,errorRows:0,skippedRows:0,complete:false,rowResults:[{row:1,status:"created",message:"Avtal skapat."}]};
 for(const data of [null,{...receipt,id:"other"},{...receipt,complete:true},{...receipt,processedRows:2},{...receipt,rowResults:[{row:2,status:"created",message:"x"}]},{...receipt,successRows:0,errorRows:1}]){
  mocks.rpc.mockResolvedValueOnce(ok(data));
  await expect(tenantImportJobCommand(input)).rejects.toThrow("kunde inte bekräftas");
 }
 mocks.rpc.mockResolvedValueOnce(ok(receipt)).mockResolvedValueOnce(ok({...receipt,status:"FAILED",complete:true}));
 await expect(tenantImportJobCommand(input)).resolves.toEqual(receipt);
 await expect(tenantImportJobCommand(input)).resolves.toMatchObject({status:"FAILED",processedRows:1,complete:true});
});

it("FV-GR-121 retries a transient read of the same saved import once", async () => {
  const input = { organizationId: "org", actorUserId: "staff", command: "read" as const, jobId: "job" };
  const receipt = { id: "job", status: "RUNNING", totalRows: 2, processedRows: 0, successRows: 0, errorRows: 0, skippedRows: 0, complete: false, rowResults: [] };
  mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST002", message: "Gateway unavailable" }, status: 502 });
  mocks.rpc.mockResolvedValueOnce({ ...ok(receipt), status: 200 });

  await expect(tenantImportJobCommand(input)).resolves.toEqual(receipt);
  const expectedParams = expect.objectContaining({ p_organization_id: "org", p_actor_user_id: "staff", p_command: "read", p_job_id: "job" });
  expect(mocks.rpc).toHaveBeenCalledTimes(2);
  expect(mocks.rpc).toHaveBeenNthCalledWith(1, "tenant_import_job_command", expectedParams);
  expect(mocks.rpc).toHaveBeenNthCalledWith(2, "tenant_import_job_command", expectedParams);
});

it("FV-GR-121 returns a saved-import failure after two unavailable responses", async () => {
  const unavailable = { data: null, error: { code: "PGRST002", message: "Gateway unavailable" }, status: 503 };
  mocks.rpc.mockResolvedValueOnce(unavailable).mockResolvedValueOnce(unavailable);
  await expect(tenantImportJobCommand({ organizationId: "org", actorUserId: "staff", command: "read", jobId: "job" }))
    .rejects.toThrow();
  expect(mocks.rpc).toHaveBeenCalledTimes(2);
});

it("FV-GR-121 does not retry import writes or denied reads", async () => {
  const input = { organizationId: "org", actorUserId: "staff", jobId: "job" };
  mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST002", message: "Gateway unavailable" }, status: 502 });
  await expect(tenantImportJobCommand({ ...input, command: "cancel" })).rejects.toThrow("Behandla importjobb misslyckades");
  expect(mocks.rpc).toHaveBeenCalledTimes(1);

  mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "42501", message: "import_permission_denied" }, status: 403 });
  await expect(tenantImportJobCommand({ ...input, command: "read" })).rejects.toThrow("Du saknar behörighet till importen");
  expect(mocks.rpc).toHaveBeenCalledTimes(2);
});

it("K94 requires day and reason together and passes both to the locked workflow",async()=>{
 const data=form({id:"move",version:"2",intent:"move_in",actualMoveInDate:"2026-03-19",...Object.fromEntries(Object.keys(moveChecklists.move_in).map(key=>[key,"1"]))});
 expect(await runMoveWorkflowAction({status:"idle"},data)).toMatchObject({status:"error"});
 expect(mocks.rpc).not.toHaveBeenCalled();
 data.set("registrationReason","Registrerad efter helg");
 mocks.rpc.mockResolvedValueOnce(ok({moveInId:"move",status:"COMPLETED"}));
 expect(await runMoveWorkflowAction({status:"idle"},data)).toMatchObject({status:"success"});
 expect(mocks.rpc).toHaveBeenLastCalledWith("run_admin_move_workflow",expect.objectContaining({
   p_checklist:expect.objectContaining({actualMoveInDate:"2026-03-19",registrationReason:"Registrerad efter helg"}),
 }));
});
