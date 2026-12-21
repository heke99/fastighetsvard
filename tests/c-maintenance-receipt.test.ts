import { expect, it, vi } from "vitest";
import { readPortalMaintenanceReceipt } from "@/lib/repositories/portal-maintenance-receipt";

const db = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({createAdminClient: () => db}));
function query(data: unknown) {
  return {select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({data})};
}
it("F13/F14 scopes the receipt and saved values to the current tenant and organization", async () => {
  const operation = query({receipt:{id:"request"}});
  const saved = query({id:"request",title:"Stored",category:"VVS",subcategory:"Avlopp"});
  db.from.mockReturnValueOnce(operation).mockReturnValueOnce(saved);
  expect(await readPortalMaintenanceReceipt("org","person","op")).toMatchObject({id:"request", title:"Stored",subcategory:"Avlopp"});
  for(const lookup of [operation,saved]){
    expect(lookup.eq).toHaveBeenCalledWith("organizationId","org");
    expect(lookup.eq).toHaveBeenCalledWith("personId","person");
  }
  expect(operation.eq).toHaveBeenCalledWith("operationId","op");
  expect(saved.eq).toHaveBeenCalledWith("id","request");
});
it("F14 never returns another operation's record or retries a failed read as a write",async()=>{
  db.from.mockReturnValueOnce(query({receipt:{id:"different"}}));
  expect(await readPortalMaintenanceReceipt("org","person","op","expected")).toBeUndefined();
  db.from.mockReturnValueOnce(query(null));
  expect(await readPortalMaintenanceReceipt("org","person","unknown")).toBeUndefined();
});
