import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import { validSigningAssetRoute, signingAssetDisposition } from "@/lib/signing-asset-route";
import { propertyScopeForPermission, SYSTEM_ROLES } from "@/lib/permissions";
import { listingTargetInScope } from "@/lib/repositories/operational-property";
import { activateSignedRentalContract, acceptRentalOffer } from "@/lib/repositories/rental-operations";
import { upsertApiCustomer } from "@/lib/repositories/external-api-records";
import { applyExternalPayment } from "@/lib/repositories/integration-operations";
import { persistExternalInvoiceRecord } from "@/lib/repositories/integration-records";
import { createCoApplicantInvite, acceptCoApplicantInvite } from "@/app/(portal)/mina-sidor/ansokningar/coapplicant-actions";
const mocks=vi.hoisted(()=>({rpc:vi.fn(),from:vi.fn(),revalidate:vi.fn()}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>mocks}));
vi.mock("@/lib/supabase/server",()=>({createServerSupabaseClient:async()=>mocks}));
vi.mock("next/cache",()=>({revalidatePath:mocks.revalidate}));
const source=(p:string)=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
beforeEach(()=>vi.resetAllMocks());

it("FAD-028: exact signing asset paths reject invalid IDs and indexes before storage",()=>{
  expect(validSigningAssetRoute("contract-1","version-2","0")).toBe(true);
  for(const [id,version,index] of [["../contract","version","0"],["contract","version/child","1"],["contract","version","00"],["contract","version","5"],["contract","version","-1"]]) expect(validSigningAssetRoute(id,version,index)).toBe(false);
  expect(signingAssetDisposition("Avtal (1)' Ö.pdf")).toContain("Avtal%20%281%29%27%20%C3%96.pdf");
  expect(signingAssetDisposition("file\r\n.pdf")).not.toMatch(/[\r\n]/);
  for(const path of ["src/app/(portal)/mina-sidor/avtal/[id]/signeringsunderlag/[version]/[index]/route.ts","src/app/admin/avtal/[id]/signering/[version]/[index]/route.ts"]){
    const route=source(path);expect(route).toContain("validSigningAssetRoute(id, version, index)");expect(route).toContain("private, no-store");
  }
});
it("FAD-034: publication refreshes its detail and countersigning is not offered without the bound version",()=>{
  const action=source("src/app/admin/avtal/[id]/signering/actions.ts");const page=source("src/app/admin/avtal/[id]/signering/page.tsx");
  expect(action).toContain("validSigningId(contractId)");expect(action).toContain("validSigningId(versionId)");
  expect(action.slice(action.indexOf("export async function publishSigningSourceAction"),action.indexOf("export async function finalizeSigningSourceAction"))).toContain("}/signering");
  expect(page).toContain("Kontrasignering är spärrad tills en verifierbar avtalsversion");
});
it("FAD-036: missing expiry is explicitly flagged and does not permit automatic partial-signing closure",()=>{
  const page=source("src/app/admin/avtal/[id]/signering/page.tsx");
  expect(page).toContain("utcTimestampForClient(deadline)");
  expect(page).toContain("Signeringsfristen saknas eller kan inte verifieras");
  expect(page).toContain("deadlineExpired && versionId");
});
it("FAD-058: invoice write refuses unknown receipts and preserves the full corrected snapshot",async()=>{
  const invoice={organizationId:"org",externalSystem:"mock",entityType:"invoice",externalId:"invoice",personId:"person",status:"SENT" as const,invoice:{totalAmount:125,vatAmount:25,lines:[]}};
  mocks.rpc.mockResolvedValueOnce({data:null,error:null}).mockResolvedValueOnce({data:{status:"updated",invoiceId:"invoice-local"},error:null});
  await expect(persistExternalInvoiceRecord(invoice)).rejects.toThrow("verifierbar kvittens");
  await expect(persistExternalInvoiceRecord(invoice)).resolves.toMatchObject({status:"updated",invoiceId:"invoice-local"});
  expect(mocks.rpc).toHaveBeenLastCalledWith("persist_external_invoice",expect.objectContaining({p_invoice:{totalAmount:125,vatAmount:25,lines:[]}}));
});
it("FAD-067: zero corrections and reversals reach the same external payment command with its source time",async()=>{
  const payment={organizationId:"org",externalSystem:"mock",externalPaymentId:"payment",externalInvoiceId:"invoice",amount:0,currency:"SEK",paidAt:new Date("2026-11-30T12:00:00Z"),sourceUpdatedAt:new Date("2026-11-30T13:00:00Z")};
  mocks.rpc.mockResolvedValueOnce({data:{status:"updated"},error:null}).mockResolvedValueOnce({data:{status:"unknown"},error:null});
  await expect(applyExternalPayment(payment)).resolves.toMatchObject({status:"updated"});
  await expect(applyExternalPayment({...payment,amount:-100})).rejects.toThrow("verifierbar kvittens");
  expect(mocks.rpc.mock.calls.map(([,args])=>[args.p_external_payment_id,args.p_amount,args.p_source_updated_at])).toEqual([["payment",0,"2026-11-30T13:00:00.000Z"],["payment",-100,"2026-11-30T13:00:00.000Z"]]);
});
it("FAD-074: first contract activation must identify the exact active contract and created move-in",async()=>{
  const input={contractId:"contract",idempotencyKey:"fixture-operation",requestHash:"fixture-hash"};
  mocks.rpc.mockResolvedValueOnce({data:{contractId:"different",status:"ACTIVE",moveInCreated:true},error:null}).mockResolvedValueOnce({data:{contractId:"contract",status:"ACTIVE",moveInCreated:false},error:null}).mockResolvedValueOnce({data:{contractId:"contract",status:"ACTIVE",moveInCreated:true},error:null});
  await expect(activateSignedRentalContract(input)).rejects.toThrow("kunde inte bekräftas");
  await expect(activateSignedRentalContract(input)).rejects.toThrow("kunde inte bekräftas");
  await expect(activateSignedRentalContract(input)).resolves.toMatchObject({contractId:"contract",status:"ACTIVE",moveInCreated:true});
});
it("FAD-094: stale or contradictory offer receipt cannot be shown as an accepted rental",async()=>{
  const input={offerId:"offer",personId:"person",idempotencyKey:"fixture-operation",requestHash:"fixture-hash"};
  mocks.rpc.mockResolvedValueOnce({data:{offerId:"different",status:"ACCEPTED",contractId:"contract",reservationId:"reservation"},error:null}).mockResolvedValueOnce({data:{offerId:"offer",status:"ACCEPTED",contractId:"contract",reservationId:"reservation"},error:null});
  await expect(acceptRentalOffer(input)).rejects.toThrow("kunde inte bekräftas");
  await expect(acceptRentalOffer(input)).resolves.toMatchObject({offerId:"offer",contractId:"contract"});
});
it("FAD-096: property-owner listing actions keep independent scopes and reject invalid targets before privileged reads",async()=>{
  const owner=SYSTEM_ROLES.find(role=>role.slug==="property-owner")!;
  const scoped={permissions:[],propertyPermissions:[{propertyId:"property-a",permissions:owner.permissions}]};
  const scope=propertyScopeForPermission(scoped,"listings","update");
  expect(scope).toEqual(["property-a"]);
  expect(await listingTargetInScope("org",scope,{mediaId:"../invalid"})).toBe(false);
  expect(await listingTargetInScope("org",scope,{unitId:"unit",listingId:""})).toBe(false);
  expect(mocks.from).not.toHaveBeenCalled();
});
it("FAD-099: duplicate and blank scopes do not become global permissions",()=>{
  const user={permissions:[],propertyPermissions:[{propertyId:"",permissions:["listings:update"]},{propertyId:"property-a",permissions:["listings:update"]},{propertyId:"property-a",permissions:["listings:update"]},{propertyId:"property-b",permissions:["listings:read"]}]};
  expect(propertyScopeForPermission(user,"listings","update")).toEqual(["property-a"]);
  expect(propertyScopeForPermission(user,"listings","read")).toEqual(["property-b"]);
  expect(propertyScopeForPermission(user,"reports","read")).toEqual([]);
});
it("FAD-113: incomplete atomic customer receipt cannot produce a duplicate or return another person",async()=>{
  mocks.rpc.mockResolvedValueOnce({data:{personId:"person"},error:null});
  await expect(upsertApiCustomer({organizationId:"org",firstName:"Test",lastName:"Person",externalSystem:"provider",externalCustomerId:"external"})).rejects.toThrow("verifierbar kvittens");
  expect(mocks.from).not.toHaveBeenCalled();
  expect(source("src/app/api/v1/customers/route.ts")).toContain("Boolean(value.external_system) === Boolean(value.external_customer_id)");
});
it("FAD-136: invalid invitation results are rejected, and a valid code refreshes its exact application",async()=>{
  const form=new FormData();form.set("email","test@example.invalid");form.set("applicationId","app");
  mocks.rpc.mockResolvedValueOnce({data:"invalid",error:null}).mockResolvedValueOnce({data:"a".repeat(64),error:null});
  await expect(createCoApplicantInvite({status:"idle"},form)).resolves.toMatchObject({status:"error"});
  await expect(createCoApplicantInvite({status:"idle"},form)).resolves.toMatchObject({status:"success",code:"a".repeat(64)});
  expect(mocks.revalidate).toHaveBeenCalledWith("/mina-sidor/ansokningar/app");
  const accept=new FormData();accept.set("token","a".repeat(64));accept.set("confirm","1");
  mocks.rpc.mockResolvedValueOnce({data:"../other",error:null});
  await expect(acceptCoApplicantInvite({status:"idle"},accept)).resolves.toMatchObject({status:"error"});
  expect(source("src/app/(portal)/mina-sidor/ansokningar/page.tsx")).toContain("Visa din ansökan och bjud in medsökande");
});
