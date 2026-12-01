import { beforeEach, expect, it, vi } from "vitest";
import { listAdminContracts, listAdminInvoices, listAdminTerminations, listAdminProperties, listAdminUnits, listAdminApplications, listAdminListings, listAdminWebhooks, listAdminIntegrations, listAdminMaintenance } from "@/lib/repositories/admin-records";
const mock = vi.hoisted(()=>({from:vi.fn(),rpc:vi.fn(),user:vi.fn()}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>({from:mock.from})}));
vi.mock("@/lib/supabase/server",()=>({createServerSupabaseClient:async()=>({rpc:mock.rpc})}));
vi.mock("@/lib/auth",()=>({getCurrentUser:mock.user}));
vi.mock("@/lib/audit",()=>({}));
type Row=Record<string,unknown>;
let rows:Record<string,Row[]>, calls:{table:string;range:number[]|null;filters:[string,string,unknown][]}[];
beforeEach(()=>{
  vi.resetAllMocks(); rows={}; calls=[];
  mock.user.mockResolvedValue({organizationId:"org"});
  mock.from.mockImplementation((table:string)=>{
    const filters:[string,string,unknown][]=[];let range:number[]|null=null;let capped=Infinity;let after:string|null=null;
    const run=()=>{
      calls.push({table,range:range?[...range]:null,filters:[...filters]});
      let matching=(rows[table]??[]).filter(row=>filters.every(([op,key,v])=>key.includes(".")||op==="not"||op==="neq"||(op==="eq"?row[key]===v:op==="in"?(v as unknown[]).includes(row[key]):true)));
      if(after!==null)matching=matching.filter(row=>String(row.id)>after!);
      if(range&&range[0]>0&&range[0]>=matching.length)return {data:null,error:{code:"PGRST103"},count:null};
      return {data:range?matching.slice(range[0],range[1]+1):matching.slice(0,capped),error:null,count:matching.length};
    };
    const q={select:()=>q,eq:(k:string,v:unknown)=>{filters.push(["eq",k,v]);return q;},in:(k:string,v:unknown)=>{filters.push(["in",k,v]);return q;},not:(k:string,_op:string,v:unknown)=>{filters.push(["not",k,v]);return q;},neq:(k:string,v:unknown)=>{filters.push(["neq",k,v]);return q;},is:()=>q,ilike:()=>q,gte:()=>q,lte:()=>q,order:()=>q,range:(a:number,b:number)=>{range=[a,b];return q;},limit:(n:number)=>{capped=n;return q;},gt:(_k:string,v:string)=>{after=v;return q;},then:(resolve:(v:unknown)=>unknown)=>Promise.resolve(run()).then(resolve)};
    return q;
  });
});
function seed(table:string,attrs:Row={}){
  rows[table]=Array.from({length:205},(_,index)=>({id:String(index).padStart(3,"0"),organizationId:"org",...attrs}));
  rows[table].push({id:"foreign",organizationId:"other",...attrs});
}
function assertRecount(table:string){
  const read=calls.filter(c=>c.table===table);
  expect(read.some(c=>c.range?.[0]===4900)).toBe(true);
  expect(read.some(c=>c.range?.[0]===0&&c.range?.[1]===0)).toBe(true);
  expect(read.every(c=>c.filters.some(([op,k,v])=>op==="eq"&&k==="organizationId"&&v==="org"))).toBe(true);
}
it("FAD148: active contract history reaches beyond 200 and stale pages preserve the exact total and filters",async()=>{
  seed("Contract",{status:"ACTIVE"});
  rows.Contract.push({id:"draft",organizationId:"org",status:"DRAFT"});
  expect(await listAdminContracts("org","ACTIVE",5)).toMatchObject({total:205,items:[{id:"200"},{id:"201"},{id:"202"},{id:"203"},{id:"204"}]});
  expect(await listAdminContracts("org","ACTIVE",99)).toEqual({items:[],total:205});
  assertRecount("Contract");
  expect(calls.filter(c=>c.table==="Contract").every(c=>c.filters.some(([,k,v])=>k==="status"&&v==="ACTIVE"))).toBe(true);
});
it.each([
  ["Invoice",()=>listAdminInvoices("org","SENT",99),{status:"SENT"}],
  ["Termination",()=>listAdminTerminations("org",99),{}],
  ["Property",()=>listAdminProperties("org",undefined,undefined,99),{}],
  ["Unit",()=>listAdminUnits("org",undefined,99),{type:"APARTMENT"}],
  ["Application",()=>listAdminApplications("org",{offset:4900,limit:50,propertyIds:null}),{}],
  ["Listing",()=>listAdminListings("org",undefined,4900,50,null,[]),{category:"RENTAL"}],
] as const)("FAD148: stale %s page recount remains scoped",async(table,read,attrs)=>{
  seed(table,attrs);
  expect(await read()).toMatchObject({total:205});
  assertRecount(table);
});
it("FAD185/149: webhook and integration parent relations are independent of their paged catalogs, including stale pages",async()=>{
  seed("WebhookSubscription");seed("IntegrationConnection");
  rows.WebhookDelivery=[{id:"delivery",organizationId:"org",status:"FAILED",subscription:{id:"old",url:"https://example.invalid/old",organizationId:"org"}}];
  rows.IntegrationSyncJob=[{id:"job",organizationId:"org",status:"FAILED",connection:{name:"Old connection",organizationId:"org"}}];
  const w=await listAdminWebhooks("org",{subscriptions:99,deliveries:1,inbound:1},true);
  expect(w.subscriptions).toEqual([]);expect(w.totals.subscriptions).toBe(205);expect(w.deliveries[0].subscription.url).toBe("https://example.invalid/old");
  assertRecount("WebhookSubscription");
  const i=await listAdminIntegrations("org",{connections:99,jobs:1,reviews:1},"",true);
  expect(i.connections).toEqual([]);expect(i.totals.connections).toBe(205);expect(i.syncJobs[0].connection.name).toBe("Old connection");
  assertRecount("IntegrationConnection");
});
it("FAD143: protected or unresolved maintenance contacts are masked, while guest and explicitly ordinary contacts retain valid phone",async()=>{
  rows.Person=[{id:"unknown-marker",organizationId:"org",firstName:"Private",protectedIdentity:null},{id:"ordinary",organizationId:"org",firstName:"Visible",protectedIdentity:false}];
  const requests=[{id:"missing",personId:"missing",contactPhone:"never-show"},{id:"marker",personId:"unknown-marker",contactPhone:"never-show"},{id:"normal",personId:"ordinary",contactPhone:"0700000000"},{id:"guest",personId:null,contactPhone:"0701111111"}];
  mock.rpc.mockResolvedValue({data:{items:requests,total:4},error:null});
  const result=await listAdminMaintenance("org","open",0,50);
  expect(result.requests.map(r=>r.contactPhone)).toEqual([null,null,"0700000000","0701111111"]);
  expect(result.requests[1].person).toMatchObject({firstName:"Skyddad",protectedIdentity:true});
  expect(JSON.stringify(result.requests)).not.toContain("never-show");
});
