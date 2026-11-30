import { beforeEach,expect,it,vi } from "vitest";
import { listAdminWebhooks,listAdminIntegrations } from "@/lib/repositories/admin-records";
const {from}=vi.hoisted(()=>({from:vi.fn()}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>({from})}));
const rows:Record<string,unknown[]> = {
  WebhookSubscription:[{id:"new-sub",organizationId:"org",deliveryCount:[{count:1}]}],
  WebhookDelivery:[{id:"old-delivery",subscription:{id:"old-sub",organizationId:"org",url:"https://example.invalid/old",isActive:true}},{id:"foreign-delivery",subscription:{id:"foreign",organizationId:"other",url:"https://example.invalid/foreign"}},{id:"missing-delivery",subscription:null}],
  InboundWebhookEvent:[],
  IntegrationConnection:[{id:"new-connection"}],
  IntegrationSyncJob:[{id:"old-job",connection:{name:"Old connection",organizationId:"org"}},{id:"foreign-job",connection:{name:"Foreign",organizationId:"other"}},{id:"missing-job",connection:null}],
  SyncReviewItem:[],Person:[]
};
const projections:Record<string,string>={};
beforeEach(()=>{
  vi.resetAllMocks();
  from.mockImplementation((table:string)=>{
    const result={data:rows[table]??[],error:null,count:table==="WebhookSubscription"?501:table==="IntegrationConnection"?101:rows[table]?.length??0};
    const q={select:(value:string)=>{projections[table]=value;return q;},eq:()=>q,order:()=>q,range:()=>Promise.resolve(result),limit:()=>Promise.resolve(result)};
    return q;
  });
});
it("FAD-185: delivers an older subscription relation independent of the visible parent page, and excludes foreign/missing relations",async()=>{
  const result=await listAdminWebhooks("org");
  expect(result.totals.subscriptions).toBe(501);
  expect(result.subscriptions.map(x=>x.id)).toEqual(["new-sub"]);
  expect(result.deliveries[0].subscription.id).toBe("old-sub");
  expect(result.deliveries.slice(1).map(x=>x.subscription)).toEqual([null,null]);
  expect(projections.WebhookDelivery).toContain("subscription:WebhookSubscription");
});
it("FAD-185: preserves older integration connection independently of the visible page",async()=>{
  const result=await listAdminIntegrations("org");
  expect(result.totals.connections).toBe(101);
  expect(result.connections.map(x=>x.id)).toEqual(["new-connection"]);
  expect(result.syncJobs[0].connection.name).toBe("Old connection");
  expect(result.syncJobs.slice(1).map(x=>x.connection)).toEqual([null,null]);
  expect(projections.IntegrationSyncJob).toContain("connection:IntegrationConnection");
});