
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { afterEach,beforeEach,expect,it,vi } from "vitest";
beforeEach(()=>vi.stubGlobal("React",React));
afterEach(()=>vi.unstubAllGlobals());
import ApplicationDetailPage from "@/app/(portal)/mina-sidor/ansokningar/[id]/page";
const {rpc}=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/auth",()=>({getCurrentUser:async()=>({personId:"person",organizationId:"org"})}));
vi.mock("@/lib/supabase/server",()=>({createServerSupabaseClient:async()=>({rpc})}));
vi.mock("@/app/(portal)/mina-sidor/ansokningar/CoApplicantForms",()=>({CreateCoApplicantInviteForm:()=>null}));
vi.mock("@/app/(portal)/mina-sidor/ansokningar/ApplicationOffer",()=>({ApplicationOffer:()=>null}));
vi.mock("@/app/(portal)/mina-sidor/ansokningar/[id]/ApplicationSupplementForm",()=>({ApplicationSupplementForm:()=>null}));
vi.mock("@/app/(portal)/mina-sidor/ansokningar/[id]/WithdrawApplicationForm",()=>({WithdrawApplicationForm:()=>null}));
it.each([[true,0,"Huvudsökande","Inga accepterade"],[false,2,"Medsökande","2 accepterade"],[true,null,"Huvudsökande","Vi kunde inte kontrollera hur många medsökande som finns just nu."]] as const)("FAD-214: displays role and reliable count %s/%s",async(isMainApplicant,coApplicantCount,role,label)=>{
 rpc.mockResolvedValue({data:{id:"app",title:"Test",status:"SUBMITTED",address:"Gata",city:"Motala",isMainApplicant,coApplicantCount,canWithdraw:false,answers:null},error:null});
 const html=renderToStaticMarkup(await ApplicationDetailPage({params:Promise.resolve({id:"app"})}));
 expect(html).toContain(role);expect(html).toContain(label);
 expect(rpc).toHaveBeenCalledWith("current_person_application_detail",{p_application_id:"app"});
});
