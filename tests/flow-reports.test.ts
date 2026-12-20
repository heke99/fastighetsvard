import {it,expect,vi} from "vitest";
import {NextRequest} from "next/server";
import {GET} from "@/app/admin/rapporter/export/route";
import {PATCH} from "@/app/api/auth/saved-searches/route";
import {mapImportSource,parseImportSource} from "@/lib/tenant-csv-ui";
import {parseTenantCsv,prepareTenantImportRows} from "@/lib/services/tenants";
import type {ReportFilters} from "@/lib/report-workspace";

const stub=vi.hoisted(()=>({update:vi.fn(async(_input:unknown)=>({data:{id:"test",updatedAt:"2026-12-20T12:00:00Z"}}))}));
vi.mock("@/lib/auth",()=>({getCurrentUser:async()=>({organizationId:"org",personId:"p",id:"u",permissions:[]})}));
vi.mock("@/lib/permissions",()=>({hasPermission:()=>true}));
vi.mock("@/lib/audit",()=>({audit:async()=>{}}));
vi.mock("@/lib/repositories/portal-records",()=>({updateMySavedSearch:stub.update}));
vi.mock("@/lib/repositories/admin-report-export",()=>({}));
vi.mock("@/lib/repositories/tenant-import-records",()=>({}));
vi.mock("@/lib/repositories/tenant-operations",()=>({}));
vi.mock("@/lib/email",()=>({}));
vi.mock("@/lib/repositories/report-workspace",()=>({getReportWorkspace:async(f:ReportFilters)=>({
  from:f.from,to:f.to,previousFrom:"2026-11-30",previousTo:"2026-11-30",days:1,
  asOf:"2026-12-20T12:00:00Z",occupancyReferenceDay:f.to,property:null,
  rows:[{kind:"work_orders",status:"DONE",number:"W1",day:f.period==="previous"?"2026-11-30":f.from,amount:0.1,currency:"SEK"}],
  groups:["DONE","APPROVED"].map((status,i)=>({kind:"work_orders",status,period:"current",currency:"SEK",count:1,amount:i?0.2:0.1,paid:0,ordinary_count:0,overdue_count:0,overdue_balance:0}))
})}));
const report=(query:string)=>GET(new Request("https://test.invalid/export?fran=2026-12-01&till=2026-12-01"+query));
it("F52 two periods export with different date labels",async()=>{
 const [now,previous]=await Promise.all(["current","previous"].map(period=>report("&matt=work_orders&period="+period)));
 expect(await now.text()).toContain("2026-12-01");
 expect(await previous.text()).toContain("2026-11-30");
 expect(previous.headers.get("content-disposition")).toContain("2026-11-30-2026-11-30");
 expect(now.headers.get("content-disposition")).not.toBe(previous.headers.get("content-disposition"));
});
it("F53 monetary summary CSV avoids binary float residue",async()=>{
 expect(await (await report("")).text()).toContain(";0.3;SEK;");
});
it.each([["F54",{areaMin:"55.5"}],["F55",{rentMin:"9000",rentMax:"7000"}]] as const)("%s PATCH validation",async(_id,fields)=>{
 const criteria={basePath:"/lediga-bostader",...fields};
 const response=await PATCH(new NextRequest("https://test.invalid/api/auth/saved-searches",{method:"PATCH",body:JSON.stringify({id:"test",name:"Hem",expectedUpdatedAt:"2026-12-19T12:00:00Z",criteria})}));
 if (_id === "F55") { expect(response.status).toBe(422); return; }
 expect(response.status).toBe(200);
 expect(stub.update).toHaveBeenLastCalledWith(expect.objectContaining({criteria}));
});
const csv="firstName;lastName;unitNumber;contractStartDate;rent;phone;email;externalCustomerId\nTest;Person;A;2026-01-01;7000;+46700000000;anna.example.invalid;ext-4";
function prepare(text:string){
 const source=parseImportSource(text);
 const mapped=mapImportSource(source,Object.fromEntries(source.headers.map(k=>[k,k])));
 const parsed=parseTenantCsv(mapped.csv);
 expect(parsed.errors).toEqual([]);
 return prepareTenantImportRows(parsed.rows)[0];
}
it("F46 lone external ID fails row preparation",()=>expect(prepare(csv)).toMatchObject({inputError:expect.stringMatching(/system/),externalCustomerId:"ext-4",externalSystem:""}));
it("F47 malformed e-mail fails row preparation",()=>expect(prepare(csv.replace(";ext-4",";"))).toMatchObject({inputError:expect.stringMatching(/e-post/),email:"anna.example.invalid"}));

it("F55 rejects an inverted rent range on creation as well as edit", async () => {
  const { POST } = await import("@/app/api/auth/saved-searches/route");
  const response = await POST(new NextRequest("https://test.invalid/api/auth/saved-searches", {
    method: "POST",
    body: JSON.stringify({ name: "Hem", criteria: { rentMin: "9000", rentMax: "7000" } }),
  }));
  expect(response.status).toBe(422);
});

it("F55 accepts open and equal boundaries and rejects inverted price and rent", async () => {
  const { validSearchRange } = await import("@/lib/saved-search");
  for (const [basePath, prefix] of [["/lediga-bostader", "rent"], ["/till-salu", "price"]]) {
    const min = prefix + "Min", max = prefix + "Max";
    expect(validSearchRange({ basePath, [min]: "0" })).toBe(true);
    expect(validSearchRange({ basePath, [max]: "999.99" })).toBe(true);
    expect(validSearchRange({ basePath, [min]: "500", [max]: "500" })).toBe(true);
    expect(validSearchRange({ basePath, [min]: "501", [max]: "500" })).toBe(false);
  }
});
