import { expect, it, vi } from "vitest";
import { listAdminImportJobs } from "@/lib/repositories/admin-records";
const {from}=vi.hoisted(()=>({from:vi.fn()}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>({from})}));
vi.mock("@/lib/auth",()=>({getCurrentUser:vi.fn()}));
vi.mock("@/lib/audit",()=>({audit:vi.fn()}));

it("K47 pages paused tenant jobs by expiry with stable ordering and no retained content",async()=>{
 const query={
  select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),not:vi.fn().mockReturnThis(),
  order:vi.fn().mockReturnThis(),range:vi.fn().mockResolvedValue({count:11,data:[{id:"job-11"}]}),
 };
 from.mockReturnValue(query);
 expect(await listAdminImportJobs("org","tenants","PAUSED",10,10)).toEqual({items:[{id:"job-11"}],total:11});
 expect(from).toHaveBeenCalledWith("ImportJob");
 expect(query.select.mock.calls[0][0]).not.toMatch(/rowResults|sourceRows/);
 expect(query.eq.mock.calls).toEqual([["organizationId","org"],["importType","tenants"],["status","RUNNING"]]);
 expect(query.not).toHaveBeenCalledWith("pausedAt","is",null);
 expect(query.order.mock.calls.map(args=>args[0])).toEqual(["finishedAt","sourceExpiresAt","createdAt","id"]);
 expect(query.range).toHaveBeenCalledWith(10,19);
});
