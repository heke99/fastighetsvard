import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { contractTypeLabel, contractDateLabel, contractPeriodNotice, isTerminationDue } from "@/lib/contract-presentation";
import { hasPublishableAmount } from "@/lib/listing-publication";
import { maintenanceCreationReceipt } from "@/lib/api/maintenance-receipt";
import { parseWebhookDestination } from "@/lib/webhook-destination";
import { createPropertyRecord } from "@/lib/repositories/admin-operations";
import { dispatchOutboxWebhooks } from "@/lib/repositories/webhook-records";
import AdminTenantsPage from "@/app/admin/hyresgaster/page";
const mocks=vi.hoisted(()=>({rpc:vi.fn(),people:vi.fn(),user:vi.fn()}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>({rpc:mocks.rpc})}));
vi.mock("@/lib/auth",()=>({getCurrentUser:mocks.user}));
vi.mock("@/lib/repositories/admin-records",()=>({listAdminPersons:mocks.people}));
const source=(p:string)=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
beforeEach(()=>{vi.resetAllMocks();vi.stubGlobal("React",React);mocks.user.mockResolvedValue({id:"staff",organizationId:"org",roleSlugs:["owner"],permissions:["persons:read"]});});
afterEach(()=>vi.unstubAllGlobals());

it("FAD-062: a catalog create requires a durable identity from the atomic audited command",async()=>{
  mocks.rpc.mockResolvedValueOnce({data:null,error:null}).mockResolvedValueOnce({data:{id:"property"},error:null});
  const input={organizationId:"org",actorUserId:"staff",operationId:"12345678-1234-4234-8234-123456789abc",values:{name:"Test"}};
  await expect(createPropertyRecord(input)).rejects.toThrow("Skapandet kunde inte bekräftas");
  await expect(createPropertyRecord(input)).resolves.toEqual({id:"property"});
  expect(mocks.rpc).toHaveBeenLastCalledWith("create_admin_property_once",{p_organization_id:"org",p_actor_user_id:"staff",p_operation_id:input.operationId,p_values:{name:"Test",publiclyListed:false}});
});
it("FAD-087: the ordinary person list fails closed if a protected identity is accidentally returned",async()=>{
  const base={roles:[],invitations:[],contractParties:[],externalReferences:[],user:null};
  mocks.people.mockResolvedValue({persons:[{...base,id:"visible",firstName:"Ordinarie",lastName:"Person",email:"visible@example.invalid",protectedIdentity:false},{...base,id:"protected",firstName:"ProtectedFixture",lastName:"Person",email:"protected@example.invalid",protectedIdentity:true}],total:2});
  const html=renderToStaticMarkup(await AdminTenantsPage({searchParams:Promise.resolve({skyddade:"1"})}));
  expect(html).toContain("Ordinarie");expect(html).not.toContain("ProtectedFixture");expect(html).not.toContain("protected@example.invalid");
  expect(mocks.people).toHaveBeenCalledWith("org",undefined,0,50,false);
});
it("FAD-091: commercial leases have a dedicated contract type label",()=>{
  expect(contractTypeLabel("COMMERCIAL")).toBe("Lokal");
  expect(contractTypeLabel("RESIDENTIAL")).toBe("Bostad");
  expect(source("src/app/(portal)/mina-sidor/avtal/[id]/page.tsx")).toContain("contractTypeLabel(contract.type)");
});
it("FAD-092: provisional and cancelled termination dates cannot look confirmed; valid offsets are accepted",()=>{
  const page=source("src/app/admin/uppsagningar/page.tsx");
  expect(page).toContain("Föreslaget – ej bekräftat");
  expect(page).toContain("Återtagen – inte gällande");
  const now=Date.parse("2026-11-30T12:00:00Z");
  expect(isTerminationDue("2026-11-30T12:00:00+00:00",now)).toBe(false);
  for (const [lastDay, midnight] of [["2026-11-30","2026-11-30T23:00:00Z"],["2027-06-30","2027-06-30T22:00:00Z"]]) {
    expect(isTerminationDue(lastDay, Date.parse(midnight)-1)).toBe(false);
    expect(isTerminationDue(lastDay, Date.parse(midnight))).toBe(true);
  }
  expect(isTerminationDue("2026-11-30T13:00:00+00:00",now)).toBe(false);
  expect(isTerminationDue("2026-02-30",now)).toBe(false);
});
it("FAD-101: publication checks require a positive finite amount in the category range",()=>{
  for(const raw of ["0","-1","1.234","Infinity","100x","1e4","10000000000"])expect(hasPublishableAmount(raw,5000,"RENTAL")).toBe(false);
  expect(hasPublishableAmount("",5000,"RENTAL")).toBe(true);
  expect(hasPublishableAmount("5000,50",null,"COMMERCIAL")).toBe(true);
  expect(hasPublishableAmount("",null,"COMMERCIAL")).toBe(false);
});
it("FAD-108: publication event producer, consumer and documented event name agree",()=>{
  const producer=source("supabase/migrations/20261127000301_require_listing_amount.sql");
  const consumer=source("supabase/migrations/20261127000610_dispatch_webhook_outbox.sql");
  expect(producer).toContain("'listing.published:' || p_listing_id");
  expect(consumer).toContain("'application.submitted', 'contract.activated', 'listing.published'");
  expect(source("src/lib/services/webhooks.ts")).toContain('"listing.published"');
  expect(source("src/lib/repositories/webhook-records.ts")).toContain('.is("retiredAt", null)');
});
it("FAD-119: an active record outside its tenancy dates is not described as an occupied current home",()=>{
  const now=new Date("2026-11-30T23:30:00Z");
  expect(contractDateLabel("2026-12-01T00:00:00Z")).toBe("2026-12-01");
  expect(contractDateLabel("2026-02-30")).toBe("Datum saknas");
  expect(contractPeriodNotice({status:"ACTIVE",isCurrentTenancy:false,startDate:"2026-12-02"},now)).toContain("ännu inte börjat");
  expect(contractPeriodNotice({status:"ACTIVE",isCurrentTenancy:false,endDate:"2026-11-30"},now)).toContain("har passerat");
  expect(contractPeriodNotice({status:"ACTIVE",isCurrentTenancy:true,endDate:"2026-11-30"},now)).toBeNull();
});
it("FAD-122: API maintenance creation exposes only an authoritative complete short receipt",()=>{
  expect(maintenanceCreationReceipt({id:"case",requestNumber:7,title:"Test",status:"RECEIVED",personId:"hidden"})).toEqual({id:"case",request_number:7,title:"Test",status:"RECEIVED"});
  for(const invalid of [null,{id:"case",requestNumber:7,title:"Test"},{id:"case",requestNumber:0,title:"Test",status:"RECEIVED"}])expect(()=>maintenanceCreationReceipt(invalid)).toThrow("skapandekvittens");
});
it("FAD-131: missing or malformed worker receipts never look like successful queue processing",async()=>{
  const single=vi.fn().mockResolvedValueOnce({data:null,error:null}).mockResolvedValueOnce({data:{processed:-1,deliveries:0,failed:0},error:null}).mockResolvedValueOnce({data:{processed:2,deliveries:2,failed:0},error:null});
  mocks.rpc.mockReturnValue({single});
  await expect(dispatchOutboxWebhooks()).rejects.toThrow("giltig kvittens");
  await expect(dispatchOutboxWebhooks()).rejects.toThrow("giltig kvittens");
  await expect(dispatchOutboxWebhooks()).resolves.toEqual({processed:2,deliveries:2,failed:0});
  expect(source("supabase/migrations/20261127000120_reclaim_expired_outbox_jobs.sql")).toContain("PROCESSING");
});
it("FAD-156: rejects ambiguous URLs before normalization and accepts encoded URL characters",()=>{
  for(const value of [" https://example.com","https://example.com/\npath","https://example.com/\\path","https://router.home.arpa"])expect(parseWebhookDestination(value)).toBeNull();
  expect(parseWebhookDestination("https://example.com/hooks?q=a%20b")?.search).toBe("?q=a%20b");
});
it("FAD-158: mobile navigation has bounded width, scroll and wrapping",()=>{
  const header=source("src/components/SiteHeader.tsx");
  expect(header).toContain("max-w-[90vw] overflow-x-hidden overflow-y-auto");
  expect(header).toContain("[overflow-wrap:anywhere]");
  expect(header).toContain('aria-modal="true"');
});
it("FAD-196: internal transfers explicitly link to contract follow-up and coordination without claiming automatic billing",()=>{
  const offer=source("src/app/(portal)/mina-sidor/ansokningar/ApplicationOffer.tsx");
  expect(offer).toContain("eventuell överlappande hyra");
  expect(offer).toContain('href="/mina-sidor/avtal"');
  const admin=source("src/app/admin/uppsagningar/page.tsx");
  expect(admin).toContain("Samordna tillträde, avflyttning och fakturering för båda avtalen");
  expect(admin).toContain("t.requestedBy?.protectedIdentity === false");
  expect(admin).toContain("Granska personens avtal");
});
