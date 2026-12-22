import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { reviewStaffRoleChangeAction, updateStaffAccessAction } from "@/app/admin/anvandare/staff-access-actions";
import RetentionReviewPage from "@/app/admin/hyresgaster/gallring/page";
import SavedSearchesPage from "@/app/(portal)/mina-sidor/bevakningar/page";
import { WorkOrderSummary } from "@/components/admin/WorkOrderSummary";
import { canCreateWorkOrderForRequest } from "@/lib/work-order-eligibility";
import { applicationPrivacyAcknowledgement } from "@/lib/application-privacy";
import { toggleWebhookSubscription } from "@/lib/repositories/admin-operations";
import { deleteApiWebhookSubscription } from "@/lib/repositories/external-api-records";
const mocks=vi.hoisted(()=>({actor:vi.fn(),staff:vi.fn(),rpc:vi.fn(),from:vi.fn(),searches:vi.fn()}));
vi.mock("@/lib/auth",()=>({getCurrentUser:mocks.actor,requirePermission:mocks.actor}));
vi.mock("@/lib/repositories/admin-records",()=>({updateStaffAccess:mocks.staff}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:()=>({rpc:mocks.rpc,from:mocks.from})}));
vi.mock("@/lib/repositories/portal-records",()=>({listMySavedSearchPage:mocks.searches,getMySavedSearch:vi.fn()}));
vi.mock("@/app/admin/hyresgaster/gallring/actions",()=>({purgeMaintenanceDocument:vi.fn(),purgeRetiredWebhookPayloads:vi.fn()}));
vi.mock("@/components/admin/ActionForm",()=>({ActionForm:({children}:{children:React.ReactNode})=>React.createElement("form",null,children)}));
vi.mock("@/app/(portal)/mina-sidor/bevakningar/DeleteSavedSearchButton",()=>({DeleteSavedSearchButton:()=>null}));
vi.mock("@/app/(portal)/mina-sidor/bevakningar/SavedSearchEditor",()=>({SavedSearchEditor:()=>null}));
vi.mock("next/cache",()=>({revalidatePath:vi.fn()}));
const source=(p:string)=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
beforeEach(()=>{vi.clearAllMocks();vi.stubGlobal("React",React);mocks.actor.mockResolvedValue({id:"owner",personId:"person",organizationId:"org",roleSlugs:["superadmin"],permissions:["*"]});});
afterEach(()=>vi.unstubAllGlobals());

it("FAD-011: the saved-search UI does not promise automatic email or SMS",async()=>{
  mocks.searches.mockResolvedValue({items:[{id:"search",name:"Bostad",criteria:{basePath:"/lediga-bostader"}}],total:1});
  const html=renderToStaticMarkup(await SavedSearchesPage({searchParams:Promise.resolve({})}));
  expect(html).toContain("Sparade sökningar skickar inga automatiska mejl eller SMS.");
  expect(html).toContain("Visa träffar");
});
it("FAD-079: own staff access cannot be inadvertently disabled or reassigned in this workspace",async()=>{
  const selfDisable = new FormData();
  selfDisable.set("userId", "owner");
  selfDisable.set("operation", "deactivate");
  selfDisable.set("confirm", "yes");
  expect(await updateStaffAccessAction({status:"idle"},selfDisable)).toMatchObject({status:"error",message:expect.stringContaining("egen åtkomst")});
  const selfReview = new FormData();
  selfReview.set("intent", "review");
  selfReview.set("userId", "owner");
  selfReview.set("roleId", "role");
  selfReview.set("version", "");
  expect(await reviewStaffRoleChangeAction({status:"idle"},selfReview)).toMatchObject({status:"error",message:expect.stringContaining("egen åtkomst")});
  expect(mocks.rpc).not.toHaveBeenCalled();
  expect(mocks.staff).not.toHaveBeenCalled();
  const form=new FormData();form.set("userId","staff");form.set("operation","deactivate");form.set("confirm","yes");
  expect(await updateStaffAccessAction({status:"idle"},form)).toMatchObject({status:"success"});
  expect(mocks.staff).toHaveBeenCalledWith({organizationId:"org",actorUserId:"owner",userId:"staff",operation:"deactivate",roleId:null});
});
it("FAD-086: acknowledgement explicitly distinguishes notice from consent",()=>{
  expect(applicationPrivacyAcknowledgement).toContain("Jag har tagit del av");
  expect(source("src/app/(public)/annons/[slug]/ansok/ApplicationForm.tsx")).toContain("inte att du lämnar ett samtycke");
  expect(source("src/app/(public)/integritetspolicy/page.tsx")).toContain("intresse (ansökningar)");
});
function updateQuery(result:{data:unknown;error:null}){
  const q={update:vi.fn(),eq:vi.fn(),is:vi.fn(),neq:vi.fn(),select:vi.fn(),maybeSingle:vi.fn().mockResolvedValue(result)};
  q.update.mockReturnValue(q);q.eq.mockReturnValue(q);q.is.mockReturnValue(q);q.neq.mockReturnValue(q);q.select.mockReturnValue(q);mocks.from.mockReturnValue(q);
  return q;
}
it("FAD-128: retirement updates only the scoped subscription and acknowledges only a changed row",async()=>{
  const q=updateQuery({data:{id:"sub"},error:null});
  expect(await deleteApiWebhookSubscription("org","sub")).toBe(true);
  expect(mocks.from).toHaveBeenCalledWith("WebhookSubscription");
  expect(q.update).toHaveBeenCalledWith(expect.objectContaining({isActive:false,retiredAt:expect.any(String)}));
  expect(q.eq).toHaveBeenCalledWith("organizationId","org");
  expect(q.is).toHaveBeenCalledWith("retiredAt",null);
  q.maybeSingle.mockResolvedValueOnce({data:null,error:null});
  expect(await deleteApiWebhookSubscription("org","sub")).toBe(false);
  expect(source("src/app/api/v1/webhook-subscriptions/[id]/route.ts")).toContain("if (retired) await audit");
});
it("FAD-130: open maintenance queue and page offset stay in the canonical database query",()=>{
  const page=source("src/app/admin/felanmalan/page.tsx");
  expect(page).toContain('filter === "closed" || filter === "all" ? filter : "open"');
  expect(page).toContain('filter === "follow_up" ? "follow_up"');
  expect(page).toContain('detailId ? 0 : (page - 1) * pageSize');
  expect(source("src/lib/repositories/admin-records.ts")).toContain('client.rpc("current_staff_maintenance_queue"');
});
it("FAD-133: only a valid stored operation identifier can survive a reload",()=>{
  const form=source("src/app/(portal)/mina-sidor/felanmalan/ny/MaintenanceForm.tsx");
  expect(form).toContain("const stored = sessionStorage.getItem(persistenceKey)");
  expect(form).toContain("[89ab]");
  expect(form).toContain("operation.current ||= crypto.randomUUID()");
  expect(form).toContain('formData.set("operationId", operation.current)');
});
it("FAD-165: mobile application action precedes the gallery and full detail",()=>{
  const page=source("src/app/(public)/annons/[slug]/page.tsx");
  const action=page.indexOf('className="btn-primary min-h-11 w-full"');
  expect(action).toBeGreaterThan(0);
  expect(action).toBeLessThan(page.indexOf('className="relative aspect-[16/8]'));
  expect(page).toContain("(!applicationClosed || existingApplicationId)");
});
it("FAD-175: completed historical orders do not block a new open request but active work does",()=>{
  expect(canCreateWorkOrderForRequest("IN_PROGRESS",[{status:"CANCELLED"},{status:"INVOICED"}])).toBe(true);
  expect(canCreateWorkOrderForRequest("IN_PROGRESS",[{status:"DONE"}])).toBe(false);
  expect(canCreateWorkOrderForRequest("CLOSED",[])).toBe(false);
  expect(canCreateWorkOrderForRequest("REJECTED",[])).toBe(false);
});
it("FAD-176: contractor address falls back to the full property address",()=>{
  const order={orderNumber:1,title:"Testorder",status:"BOOKED",priority:"NORMAL",description:"Test",createdAt:"2026-11-30T12:00:00Z",request:{unit:{address:"",city:null},property:{address:"Testgatan 1",city:"Motala"}}};
  const html=renderToStaticMarkup(React.createElement(WorkOrderSummary,{order,contractor:true}));
  expect(html).toContain("Testgatan 1, Motala");expect(html).toContain("destination=Testgatan%201%2C%20Motala%2C%20Sverige");
  expect(html).not.toContain("undefined,");
});
it("FAD-178: retention review handles both zoned and broken historical timestamps",async()=>{
  mocks.rpc.mockResolvedValue({error:null,data:{total:2,items:[{id:"a",type:"OTHER",retentionUntil:"2026-11-30T23:30:00+00:00",createdAt:"2026-11-01T10:00:00",sizeBytes:1024,mimeType:"application/pdf",archived:false,canPurge:false,purgePending:false,requestStatus:null},{id:"b",type:"OTHER",retentionUntil:"invalid",createdAt:"2026-11-01T10:00:00Z",sizeBytes:1024,mimeType:"application/pdf",archived:false,canPurge:false,purgePending:false,requestStatus:null}]}});
  const html=renderToStaticMarkup(await RetentionReviewPage({searchParams:Promise.resolve({})}));
  expect(html).toContain("1 dec");expect(html).toContain("Skapat:");expect(html).toContain("Ogiltigt datum");
  expect(html).not.toContain("Gallra bilagan");
});
it("FAD-181: admin menu supports ArrowDown entry and Escape focus return",()=>{
  const nav=source("src/app/admin/AdminNav.tsx");
  expect(nav).toContain('event.key !== "ArrowDown"');expect(nav).toContain('querySelector<HTMLElement>("a[href]")?.focus()');
  expect(nav).toContain('event.key === "Escape" && open');expect(nav).toContain("menuButton.current?.focus()");
});
it("FAD-182: repeated disable has no changed-row receipt and cannot audit a second state change",async()=>{
  const q=updateQuery({data:null,error:null});
  expect(await toggleWebhookSubscription("org","sub",false)).toBe(false);
  expect(q.neq).toHaveBeenCalledWith("isActive",false);
  expect(q.is).toHaveBeenCalledWith("retiredAt",null);
  q.maybeSingle.mockResolvedValueOnce({data:{id:"sub"},error:null});
  expect(await toggleWebhookSubscription("org","sub",false)).toBe(true);
  expect(source("src/app/admin/actions.ts")).toContain("if (changed) await audit");
});
