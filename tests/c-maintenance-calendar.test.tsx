import React from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { it, vi, expect } from "vitest";
import Calendar from "@/app/entreprenor/kalender/page";
import Orders from "@/app/entreprenor/page";
vi.stubGlobal("React",React);
const stub=vi.hoisted(()=>({order:vi.fn(),calendar:vi.fn()}));
vi.mock("@/app/entreprenor/access",()=>({getContractorWorkspaceUser:async()=>({id:"id"})}));
vi.mock("@/lib/repositories/contractor-calendar",()=>({getContractorCalendar:stub.calendar}));
vi.mock("@/lib/repositories/work-order-workspace",()=>({listWorkOrderWorkspace:async()=>({items:[],total:0}),getWorkOrderWorkspaceDetail:stub.order}));
vi.mock("@/app/entreprenor/ContractorActions",()=>({ContractorWorkOrderActions:()=>null}));
vi.mock("@/components/admin/WorkOrderFilters",()=>({WorkOrderFilters:()=>null}));
vi.mock("@/components/admin/WorkOrderSummary",()=>({WorkOrderSummary:()=>null}));
vi.mock("@/components/work-orders/WorkOrderPhotos",()=>({WorkOrderPhotos:()=>null}));
vi.mock("@/components/QueryForm",()=>({QueryForm:"form"}));
vi.mock("next/link",()=>({default:"a"}));

it.each(["BOOKED","APPROVED"])("F35 retains the agenda on return from %s",async(status)=>{
 const order={id:"w1",orderNumber:1,title:"Underhåll",status,scheduledAt:"2027-01-10T11:00:00Z"};
 stub.calendar.mockResolvedValue({days:{"2027-01-10":51},items:[order],total:51});
 stub.order.mockResolvedValue(order);
 const page=render(await Calendar({searchParams:Promise.resolve({manad:"2027-01",dag:"2027-01-10",sida:"2"})}));
 const href=page.match(/href="(\/entreprenor\?order=w1[^"]*)"/)?.[1]?.replaceAll("&amp;","&");
 const params=Object.fromEntries(new URL(href!,"https://test.invalid").searchParams);
 expect(params).toMatchObject({manad:"2027-01",dag:"2027-01-10",sida:"2",fran:"kalender"});
 const detail=render(await Orders({searchParams:Promise.resolve(params)}));
 expect(detail).toContain("Tillbaka till kalendern");
 expect(detail).toContain("/entreprenor/kalender?manad=2027-01&amp;dag=2027-01-10&amp;sida=2");
 const ordinary=render(await Orders({searchParams:Promise.resolve({order:"w1",sida:"2"})}));
 expect(ordinary).not.toContain("Tillbaka till kalendern");
 expect(ordinary).toContain("Till mina arbetsorder");
});

it("K73/K103 preserves all list filters for today's jobs and resets only the page for a status switch", async () => {
  const order={id:"today",orderNumber:1,title:"Tak",status:"BOOKED",scheduledAt:"2027-01-10T11:00:00Z"};
  stub.calendar.mockResolvedValue({days:{},items:[order],total:1});
  stub.order.mockResolvedValue(order);
  const filters = {q:"Tak",prio:"URGENT",tid:"upcoming",sort:"oldest"};
  const page = render(await Orders({searchParams:Promise.resolve({...filters,status:"all",sida:"2"})}));
  const links = Array.from(page.matchAll(/href="(\/entreprenor\?[^"]*)"/g),
    match => Object.fromEntries(new URL(match[1].replaceAll("&amp;","&"),"https://fixture.invalid").searchParams));
  expect(links.find(link => link.order === "today")).toEqual({...filters,status:"all",order:"today",sida:"2"});
  for(const status of ["active","new","BOOKED","IN_PROGRESS","completed","all"])
    expect(links.find(link => link.status === status && !link.order)).toEqual({...filters,status});
});
it("K89/K119 syncs the month chooser and provides a focusable shortcut before the date grid",async()=>{
  stub.calendar.mockResolvedValue({days:{},items:[],total:0});
  for (const month of ["2026-10","2026-11","2026-12"]) {
    const tree = await Calendar({searchParams:Promise.resolve({manad:month,dag:month+"-03"})});
    const page = render(tree);
    expect(page).toContain('value="'+month+'"');
    expect(page).toContain("Uppdrag "+month+"-03");
    expect(page).toContain('href="#agenda"');
    expect(page.indexOf('href="#agenda"')).toBeLessThan(page.indexOf('aria-label="Välj dag"'));
    expect(page).toMatch(/id="agenda"[^>]+tabindex="-1"/i);
  }
});
