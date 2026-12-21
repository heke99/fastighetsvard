import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { it, vi, expect, beforeEach, afterEach } from "vitest";
import { createMaintenanceAction } from "@/app/(portal)/mina-sidor/felanmalan/ny/actions";
import { WorkOrderSummary } from "@/components/admin/WorkOrderSummary";

const create = vi.hoisted(()=>vi.fn());
vi.mock("@/lib/auth",()=>({getCurrentUser:async()=>({id:"test",personId:"person",organizationId:"org"})}));
vi.mock("@/lib/repositories/portal-records",()=>({listMyRentalUnits:async()=>[{id:"u1",propertyId:"p1"}]}));
vi.mock("@/lib/services/maintenance",()=>({createMaintenanceRequest:create}));
vi.mock("@/lib/repositories/maintenance-files",()=>({}));
vi.mock("@/lib/repositories/portal-maintenance-receipt", () => ({ readPortalMaintenanceReceipt: async () => undefined }));
beforeEach(()=>{
  vi.stubGlobal("React",React);
  create.mockReset().mockResolvedValue({id:"request",requestNumber:1});
});
afterEach(()=>vi.unstubAllGlobals());
async function submit(changes:Record<string,string>) {
  const values = {operationId:"11111111-2222-4333-8444-555555555555",locationId:"unit:u1",
    category:"VVS",title:"Avlopp",description:"Vatten rinner inte undan.",...changes};
  const form=new FormData();
  for(const [key,value] of Object.entries(values))form.set(key,value);
  return createMaintenanceAction({status:"idle"},form);
}
function summary(request:Record<string,unknown>,contractor=true){
  return renderToStaticMarkup(React.createElement(WorkOrderSummary,{contractor,order:{
    orderNumber:1,status:"BOOKED",priority:"NORMAL",title:"Avlopp",description:"Stopp i avloppet",
    createdAt:"2026-12-19T13:00:00",request
  }}));
}
it("F12 behåller ett uttryckligt val på valt objekt",async()=>{
  expect((await submit({masterKeyAllowed:"1"})).status).toBe("saved");
  expect(create.mock.calls[0][1].masterKeyAllowed).toBe(true);
});
it("F12 får inte presentera hushållets godkännande för gemensamma utrymmen",async()=>{
  const result=await submit({locationId:"property:p1",masterKeyAllowed:"1",petsInHome:"1"});
  if(result.status==="error"){expect(create).not.toHaveBeenCalled();return;}
  const sent=create.mock.calls[0][1];
  expect(sent.unitId).toBeUndefined();
  const html=summary({...sent,property:{address:"Testvägen 1",city:"Teststad"}});
  expect(sent.masterKeyAllowed || sent.petsInHome || html.includes("Hyresgästen tillåter huvudnyckel")).toBeFalsy();
});
it.each([
  ["blanksteg",{title:"   ",description:"          "}],
  ["framtida upptäcktsdatum",{discoveredAt:"2099-12-31"}]
] as const)("F15 stoppar %s innan ärendet skapas",async(_,data)=>{
  const result=await submit(data);
  expect(result.status).toBe("error");
  expect(create).not.toHaveBeenCalled();
});
it.each([true,false])("F16 visar objektnummer och rum i arbetsorder, entreprenör=%s",contractor=>{
  const html=summary({unitId:"u1",room:"Badrum",unit:{unitNumber:"A1102",address:"Testvägen 1",city:"Teststad"}},contractor);
  expect(html).toContain("Testvägen 1");
  expect([html.includes("A1102"),html.includes("Badrum")]).toEqual([true,true]);
});
it("F13 validates the selected problem and category together",async()=>{
  expect((await submit({subcategory:"Belysning"})).status).toBe("error");
  expect(create).not.toHaveBeenCalled();
  expect((await submit({category:"El",subcategory:"Belysning"})).status).toBe("saved");
  expect(create.mock.calls[0][1].subcategory).toBe("Belysning");
});
it("F14 offers a new attempt only after a confirmed conflict",async()=>{
  create.mockRejectedValueOnce(new Error("conflict",{cause:"maintenance_operation_conflict"}));
  expect((await submit({})).operationConflict).toBe(true);
  create.mockRejectedValueOnce(new Error("connection"));
  expect((await submit({})).operationConflict).toBeFalsy();
});

it("F15 accepts blank, yesterday and today and rejects tomorrow at Swedish midnight", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date("2026-07-14T22:00:00Z"));
    for (const discoveredAt of ["", "2026-07-14", "2026-07-15"]) {
      expect((await submit({discoveredAt})).status).toBe("saved");
    }
    expect((await submit({discoveredAt: "2026-07-16"})).status).toBe("error");
    expect(create).toHaveBeenCalledTimes(3);
  } finally { vi.useRealTimers(); }
});
it("F16 identifies shared space and hides old unit-specific permission", () => {
  const html = summary({propertyId:"p", unitId:null, masterKeyAllowed:true, petsInHome:true, property:{address:"Gatan 1",city:"Teststad"}});
  expect(html).toContain("Gemensamt utrymme");
  expect(html).toContain("Ej tillämpligt");
  expect(html).not.toContain("Hyresgästen tillåter huvudnyckel");
});
