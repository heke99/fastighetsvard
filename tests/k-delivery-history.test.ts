import { beforeEach, expect, it, vi } from "vitest";
import { canReadDeliveryHistory, deliveryHistory } from "@/lib/repositories/delivery-history";
import type { CurrentUser } from "@/lib/auth";

const rpc = vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>({rpc})}));
const actor = {organizationId:"org",id:"actor",permissions:["*"],roleSlugs:["superadmin"],supplierId:null} as CurrentUser;
beforeEach(()=>rpc.mockReset());

it("K13 rejects scoped, supplier and ordinary inbox readers before fetching metadata",async()=>{
  for (const change of [{permissions:["messages:read"]},{roleSlugs:["property-manager"]},{supplierId:"vendor"},{organizationId:null}]) {
    expect(canReadDeliveryHistory({...actor,...change})).toBe(false);
    expect(await deliveryHistory({...actor,...change},1,10)).toBeNull();
  }
  expect(rpc).not.toHaveBeenCalled();
});
it("K13 binds actor and organization to a page and distinguishes outages from an empty history",async()=>{
  rpc.mockResolvedValueOnce({data:null,error:{code:"42501"}}).mockResolvedValueOnce({data:{items:[],total:0}});
  expect(await deliveryHistory(actor,3,25)).toBeNull();
  expect(rpc).toHaveBeenCalledWith("portal_delivery_history",{p_org:"org",p_actor:"actor",p_offset:50,p_limit:25});
  expect(await deliveryHistory(actor,1,25)).toEqual({items:[],total:0});
});
