import { renderPortal } from "./render-portal";
import React from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import Overview from "@/app/(portal)/mina-sidor/page";
import Inbox from "@/app/(portal)/mina-sidor/meddelanden/page";

const data=vi.hoisted(()=>({
  list:vi.fn(),counts:vi.fn(),inbox:vi.fn(),contracts:vi.fn(),source:vi.fn()
}));
vi.mock("@/lib/auth",()=>({getCurrentUser:async()=>({personId:"person",organizationId:"org",person:{firstName:"Test"}})}));
vi.mock("@/lib/branding",()=>({getBranding:()=>({supportEmail:"test@example.invalid",brandName:"Test"})}));
vi.mock("@/lib/repositories/public-catalog",()=>({getCurrentActiveTenancy:async()=>null}));
vi.mock("@/lib/repositories/contract-signing-source",()=>({getCurrentSigningSource:data.source,getMySigningEvidence:async()=>null}));
vi.mock("@/lib/repositories/portal-records",()=>({
  getMyContract:async()=> (await data.contracts())[0], listMyContracts:data.contracts,
  listMyApplications:data.list,listMyUpcomingViewings:async()=>[],getMyPortalSummary:data.counts,
}));
vi.mock("@/lib/repositories/portal-inbox",async(importOriginal)=>({
  ...await importOriginal<typeof import("@/lib/repositories/portal-inbox")>(),getMyInboxUnreadCounts: async () => ({messages:0, notifications:0}), listMyInboxPage:data.inbox
}));
vi.mock("@/components/QueryForm",()=>({QueryForm:"form"}));
vi.mock("@/components/EmergencyContact",()=>({EmergencyContact:()=>null}));
vi.mock("@/components/ListingCard",()=>({formatSek:String}));
vi.mock("@/lib/services/contracts",()=>({}));
vi.mock("@/app/(portal)/mina-sidor/avtal/[id]/forms",()=>({SignContractForm:()=>null,TerminateContractForm:()=>null}));
const zero={unpaidInvoices:[],activeRequests:[],unreadNotifications:0,unreadMessages:0,unpaidInvoiceCount:0,activeRequestCount:0,activeApplicationCount:0,notifications:[],favoritesCount:0,savedSearchesCount:0};
const notice={id:"n1",title:"Viktig testnotis",body:"Test",isImportant:true,readAt:null,createdAt:"2026-12-20T13:00:00"};
beforeEach(()=>{
  vi.stubGlobal("React",React);vi.resetAllMocks();
  data.list.mockResolvedValue([]);data.counts.mockResolvedValue(zero);
  data.inbox.mockResolvedValue({items:[],total:0});data.contracts.mockResolvedValue([]);
});
afterEach(()=>vi.unstubAllGlobals());
const href=(html:string,label:string)=>[...html.matchAll(/<a [^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/g)].find(m=>m[2].trim()===label)?.[1]?.replaceAll("&amp;","&");
it("F17 visar inte två olästa händelser och inga nya händelser samtidigt",async()=>{
  data.counts.mockResolvedValue({...zero,unreadMessages:2});
  const html=await renderPortal(await Overview());
  const section=html.slice(html.indexOf("Händelser"),html.indexOf("Händelser")+520).replace(/<[^>]+>/g," ");
  expect(/2 olästa/.test(section) && section.includes("Inga nya händelser")).toBe(false);
});
it("F18 samlingslänken når den enda viktiga notisen",async()=>{
  data.inbox.mockImplementation(async(kind:string)=>kind==="notification"?{items:[notice],total:1}:{items:[],total:0});
  const html=await renderPortal(await Overview());
  expect(html).toContain(notice.title);
  const target=href(html,"Visa viktiga notiser");
  expect(target).toBeTruthy();
  const params=Object.fromEntries(new URL(target!,"https://test.invalid").searchParams);
  const opened=render(await Inbox({searchParams:Promise.resolve(params)}));
  expect(opened.includes(notice.title)).toBe(true);
});
it("F19 Visa även lästa behåller ärende, söktext, flik och viktighet",async()=>{
  const expected={typ:"notiser",arendetyp:"contract",arende:"c1",q:"avtal",viktigt:"1"};
  const html=render(await Inbox({searchParams:Promise.resolve({...expected,olasta:"1"})}));
  const target=href(html,"Visa även lästa");
  expect(target).toBeTruthy();
  expect(Object.fromEntries(new URL(target!,"https://test.invalid").searchParams)).toEqual(expected);
});
it("F17 visar hela antalet olästa notiser när förhandsvisningen är begränsad",async()=>{
  data.counts.mockResolvedValue({...zero,unreadMessages:2,unreadNotifications:8,notifications:[notice]});
  const html=await renderPortal(await Overview());
  expect(html).toContain("8 olästa");
  expect(href(html,"Olästa notiser")).toBe("/mina-sidor/meddelanden?typ=notiser&olasta=1");
});
it("F18 separata länkar filtrerar båda typerna när fler finns",async()=>{
  data.inbox.mockResolvedValue({items:[notice],total:55});
  const html=await renderPortal(await Overview());
  for(const kind of ["meddelanden","notiser"]) {
    const target=href(html,"Visa viktiga "+kind);
    expect(target).toBe("/mina-sidor/meddelanden?typ="+kind+"&viktigt=1&olasta=1");
  }
});
it("F19 starts messages on page one without dropping other filters",async()=>{
  const params = {typ:"meddelanden",q:"prov",sida:"2",olasta:"1"};
  await expect(Inbox({searchParams:Promise.resolve(params)})).rejects.toMatchObject({
    digest:expect.stringContaining("/mina-sidor/meddelanden?typ=meddelanden&olasta=1&q=prov&sida=1")
  });
  const html=render(await Inbox({searchParams:Promise.resolve({...params,sida:"1"})}));
  expect(href(html,"Visa även lästa")).toBe("?typ=meddelanden&q=prov");
});
