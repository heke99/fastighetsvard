import React from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { it, vi, expect, beforeEach, afterEach } from "vitest";
import Detail from "@/app/(portal)/mina-sidor/ansokningar/[id]/page";
import List from "@/app/(portal)/mina-sidor/ansokningar/page";
import { getMyApplicationPrefill } from "@/lib/repositories/application-prefill";
import { ApplicationForm } from "@/app/(public)/annons/[slug]/ansok/ApplicationForm";
const mock=vi.hoisted(()=>({rpc:vi.fn(),list:vi.fn()}));
vi.mock("@/lib/auth",()=>({getCurrentUser:async()=>({personId:"person",organizationId:"org"})}));
vi.mock("@/lib/supabase/server",()=>({
  createServerSupabaseClient:async()=>({rpc:mock.rpc,from:()=>({
    select(){return this},eq(){return this},gt(){return this},order(){return this},limit(){return this},
    maybeSingle:async()=>({data:null,error:null})
  })})
}));
vi.mock("@/lib/repositories/portal-records",()=>({listMyApplicationPage:mock.list}));
vi.mock("@/components/QueryForm",()=>({QueryForm:"form"}));
vi.mock("@/components/ui/UnsavedChangesGuard",()=>({UnsavedChangesGuard:()=>null}));
vi.mock("@/app/(public)/annons/[slug]/ansok/actions",()=>({}));
vi.mock("@/app/(portal)/mina-sidor/ansokningar/CoApplicantForms",()=>({
  CreateCoApplicantInviteForm:()=>null,AcceptCoApplicantInviteForm:()=>null
}));
vi.mock("@/app/(portal)/mina-sidor/ansokningar/ApplicationOffer",()=>({ApplicationOffer:()=>"Svara på erbjudandet"}));
vi.mock("@/app/(portal)/mina-sidor/ansokningar/[id]/ApplicationSupplementForm",()=>({ApplicationSupplementForm:()=>null}));
vi.mock("@/app/(portal)/mina-sidor/ansokningar/[id]/WithdrawApplicationForm",()=>({WithdrawApplicationForm:()=>"Återkalla ansökan"}));
const detail={id:"a",title:"Testobjekt",address:"Testvägen",city:"Teststad",isMainApplicant:true,
  status:"SUBMITTED",submittedAt:"2026-12-19T23:30:00",coApplicantCount:0,canWithdraw:true};
const listRow={...detail,listing:{title:"Testobjekt",unit:{address:"Testvägen",city:"Teststad"}},
  members:[{personId:"person",role:"MAIN_APPLICANT"}],offers:[]};
async function readDetail(changes:Record<string,unknown>={}){
  mock.rpc.mockResolvedValue({data:{...detail,...changes},error:null});
  return render(await Detail({params:Promise.resolve({id:"a"})}));
}
beforeEach(()=>{vi.stubGlobal("React",React);vi.resetAllMocks()});
afterEach(()=>vi.unstubAllGlobals());
it("F20 utgånget SENT kan återkallas enligt skrivregeln",async()=>{
  // SQL and rendering are exercised separately.
  mock.list.mockResolvedValue({total:1,items:[{...listRow,status:"OFFER_SENT",offers:[
    {id:"o",status:"SENT",personId:"person",expiresAt:"2020-12-30T12:00:00"}
  ]}]});
  const list=render(await List({searchParams:Promise.resolve({})}));
  const html=await readDetail({status:"OFFER_SENT",canWithdraw:true});
  expect(list).toContain("Utgånget");
  expect(html).not.toContain("Svara på erbjudandet");
  expect(html.includes("Återkalla ansökan")).toBe(true);
});
it("F22 återger huvudpersonens inskickade uppgifter och ett läsbart datum",async()=>{
  const html=await readDetail({answers:{currentHousing:"hyresratt",employment:"anstalld",
    employmentType:"tillsvidare",monthlyIncome:23456,desiredMoveInDate:"2027-03-01T00:00:00.000Z"}});
  expect(html).toContain("2027-03-01");
  expect([/boendeform|hyresrätt/i.test(html),/sysselsättning|anställd/i.test(html),
    /anställningsform|tillsvidare/i.test(html),!html.includes("T00:00:00.000Z")]).toEqual([true,true,true,true]);
});
it("F23 ger inte besked om ifyllda uppgifter när samtliga svar är tomma",async()=>{
  mock.rpc.mockResolvedValue({data:{submittedAt:detail.submittedAt,answers:{employment:"",currentHousing:null,monthlyIncome:null}},error:null});
  const prefill=await getMyApplicationPrefill();
  const html=render(React.createElement(ApplicationForm,{listingId:"l1",slug:"test",hasActiveContract:false,
    idempotencyKey:"11111111-2222-4333-8444-555555555555",initialAnswers:prefill?.answers,priorSubmittedAt:prefill?.submittedAt}));
  expect(html.includes("Vi har fyllt i uppgifter")).toBe(false);
});
it("F25 listan och detaljen visar svenskt inlämningsdatum",async()=>{
  mock.list.mockResolvedValue({total:1,items:[listRow]});
  const list=render(await List({searchParams:Promise.resolve({})}));
  const html=await readDetail();
  expect([list,html].map(h=>h.includes("2026-12-20"))).toEqual([true,true]);
});
it("F22 keeps main applicant answers private",async()=>{
 const html=await readDetail({isMainApplicant:false,answers:{employer:"Private employer"}});
 expect(html).not.toContain("Private employer");
});
it("F25 formats the Swedish summer and winter day and leaves dates intact", async()=>{
 const {stockholmDay}=await import("@/lib/stockholm-time");
 expect(stockholmDay("2026-06-19T22:30:00")).toBe("2026-06-20");
 expect(stockholmDay("2026-12-19T23:30:00Z")).toBe("2026-12-20");
 expect(stockholmDay("2026-06-19")).toBe("2026-06-19");
});
