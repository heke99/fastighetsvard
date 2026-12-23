import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { resendConfirmationAction } from "@/app/(public)/auth-actions";
import { POST } from "@/app/api/auth/saved-searches/route";
import { submitApplicationAction } from "@/app/(public)/annons/[slug]/ansok/actions";
import { resolveMaintenanceRentalLocation } from "@/lib/maintenance-location-label";
import { isOpenOffer } from "@/lib/offer-availability";
import { AdminPagination } from "@/components/admin/AdminPagination";
import { ListingCard, type ListingWithUnit } from "@/components/ListingCard";
import { ListingMediaGallery } from "@/components/ListingMediaGallery";
import PropertiesPage from "@/app/(public)/vara-fastigheter/page";
const mocks=vi.hoisted(()=>({resend:vi.fn(),createSearch:vi.fn(),submit:vi.fn(),properties:vi.fn()}));
vi.mock("@/lib/auth", () => ({
  getCurrentUser: async () => ({ personId: "person", organizationId: "org" }),
  getCurrentUserSession: async () => ({ status: "authenticated", user: { personId: "person", organizationId: "org" } }),
  login: vi.fn(),
  getClientIp: vi.fn(),
  AuthError: class extends Error {},
}));
vi.mock("@/lib/services/accounts",()=>({registerAccount:vi.fn(),activateInvitation:vi.fn()}));
vi.mock("@/lib/audit",()=>({audit:vi.fn()}));
vi.mock("@/lib/app-url",()=>({getAppUrl:()=>"https://app.invalid"}));
vi.mock("@/lib/supabase/server",()=>({createServerSupabaseClient:async()=>({auth:{resend:mocks.resend}})}));
vi.mock("@/lib/repositories/account-lookups",()=>({findUserByAuthId:vi.fn(),findUserForPasswordReset:vi.fn()}));
vi.mock("@/lib/services/applications",()=>({submitApplication:mocks.submit}));
vi.mock("@/lib/repositories/portal-records",()=>({createMySavedSearch:mocks.createSearch,deleteMySavedSearch:vi.fn(),updateMySavedSearch:vi.fn()}));
vi.mock("@/lib/repositories/public-catalog",()=>({listPublicProperties:mocks.properties}));
vi.mock("@/lib/branding",()=>({getBranding:()=>({brandName:"FaddeBo",legalName:"Test"})}));
vi.mock("@/components/FavoriteButton",()=>({FavoriteButton:()=>null}));
vi.mock("@/components/ListingPhoto",()=>({ListingPhoto:({alt}:{alt:string})=>React.createElement("span",{"data-alt":alt})}));
const source=(p:string)=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
afterEach(()=>{vi.clearAllMocks();vi.unstubAllGlobals();vi.restoreAllMocks();});
const render=(element:React.ReactElement)=>{vi.stubGlobal("React",React);return renderToStaticMarkup(element);};

it("FAD-003: every configured cron path has its GET handler and secret guard",()=>{
  const config=JSON.parse(source("vercel.json")) as {crons:{path:string}[]};
  expect(config.crons.length).toBeGreaterThan(0);
  for(const cron of config.crons){const handler=source("src/app"+cron.path+"/route.ts");expect(handler).toContain("export async function GET");expect(handler).toContain("CRON_SECRET");}
});
it("FAD-008: application queue paging beyond 100 retains pending filters",()=>{
  const page=source("src/app/admin/ansokningar/page.tsx");expect(page).toContain("offset: (page - 1) * pageSize");expect(page).toContain("limit: pageSize");expect(page).toContain("propertyIds: readScope");
  const html=render(React.createElement(AdminPagination,{page:3,total:251,pageSize:50,query:{status:"active",annons:"listing"}}));
  expect(html).toContain("101–150 av 251");expect(html).toContain("status=active&amp;annons=listing");
});
it("FAD-053: provider outcomes have the same neutral copy; transport loss is recoverable",async()=>{
  vi.spyOn(console,"error").mockImplementation(()=>undefined);
  const form=new FormData();form.set("email","test@example.invalid");
  mocks.resend.mockResolvedValueOnce({error:null}).mockResolvedValueOnce({error:{status:400,code:"fixture"}});
  const first=await resendConfirmationAction({status:"idle"},form);
  expect(first).toMatchObject({status:"idle"});expect(first.message).toContain("kan vi inte bekräfta");
  expect(await resendConfirmationAction({status:"idle"},form)).toEqual(first);
  mocks.resend.mockRejectedValueOnce(new Error("network"));
  expect(await resendConfirmationAction({status:"idle"},form)).toMatchObject({status:"error",message:expect.stringContaining("försök igen")});
});
it("FAD-059: common areas require a current rental property and never invent a unit",()=>{
  const units=[{id:"a",propertyId:"p"},{id:"b",propertyId:"q"},{id:"missing",propertyId:null}];
  expect(resolveMaintenanceRentalLocation(units,"property:q")).toEqual({unitId:undefined,propertyId:"q"});
  expect(resolveMaintenanceRentalLocation(units,"unit:a")).toEqual({unitId:"a",propertyId:"p"});
  for(const location of ["property:other","unit:other","unit:missing","general",""])expect(resolveMaintenanceRentalLocation(units,location)).toEqual({unitId:undefined,propertyId:undefined});
});
it("FAD-081: a malformed internal-transfer value is rejected before submit",async()=>{
  const form=new FormData();Object.entries({listingId:"listing",slug:"slug",idempotencyKey:crypto.randomUUID(),employment:"anstalld",monthlyIncome:"25000",consent:"1",isInternalTransfer:"0"}).forEach(([k,v])=>form.set(k,v));
  expect(await submitApplicationAction({status:"idle"},form)).toMatchObject({status:"error"});
  expect(mocks.submit).not.toHaveBeenCalled();
});
it("FAD-082: admin detail projects all original application answer fields",()=>{
  const page=source("src/app/admin/ansokningar/[id]/page.tsx");
  for(const key of ["desiredMoveInDate","currentLandlord","references","specialNeeds","monthlyIncome","message"])expect(page).toContain("application."+key);
  expect(page).toContain("Number.isFinite(date.getTime())");
});
it("FAD-083: both sides of supplement workflow bind fields and feedback",()=>{
  const request=source("src/components/admin/SupplementRequestFields.tsx"),reply=source("src/app/(portal)/mina-sidor/ansokningar/[id]/ApplicationSupplementForm.tsx");
  expect(request).toContain('name="supplementRequest" required');expect(reply).toContain('name="applicationId" value={applicationId}');expect(reply).toContain("aria-describedby={state.status ===");
});
it("FAD-093: offers permission is independent and expiry uses UTC in admin",()=>{
  const page=source("src/app/admin/ansokningar/[id]/page.tsx");
  expect(page).toContain('propertyScopeForPermission(user, "offers", "create")');expect(page).toContain("canSendOffer = canOffer");expect(page).toContain("!isOpenOffer(sentOffer)");
  expect(isOpenOffer({status:"SENT",expiresAt:"2026-12-01 10:00:00"},Date.parse("2026-12-01T10:00:00Z"))).toBe(false);
});
it("FAD-103: applicant person link uses encoded identity and only full read permission",()=>{
  const page=source("src/app/admin/ansokningar/[id]/page.tsx");
  expect(page).toContain('propertyScopeForPermission(user, "persons", "read") === null');
  expect(page).toContain("!person.protectedIdentity");expect(page).toContain("encodeURIComponent(application.mainApplicantPersonId)");
});
const listing={id:"listing",slug:"test",title:"Testbostad",category:"RENTAL",rent:5000,unit:{type:"APARTMENT",address:"Testvägen",city:"Motala",media:[{id:"cover",kind:"IMAGE",url:"https://app.invalid/image",caption:"   "}]}} as unknown as ListingWithUnit;
it("FAD-109: the visible read-more text is inside the real listing link",()=>{
  const html=render(React.createElement(ListingCard,{listing,showFavorite:false}));
  const link=html.match(/<a[^>]*href="\/annons\/test"[^>]*>[\s\S]*?<\/a>/);
  expect(link?.[0]).toContain("Läs mer");expect(link?.[0]).toContain("Testbostad");
});
it("FAD-111: mobile focus trap excludes hidden layout controls and restores trigger",()=>{
  const header=source("src/components/SiteHeader.tsx");
  expect(header).toContain('element.closest("[hidden], [inert]")');expect(header).toContain("element.getClientRects().length > 0");expect(header).toContain("mobileButtonRef.current?.focus()");
});
it("FAD-117: whitespace captions get meaningful fallback on cards and galleries",()=>{
  expect(render(React.createElement(ListingCard,{listing,showFavorite:false}))).toContain('data-alt="Bild på Testbostad"');
  expect(render(React.createElement(ListingMediaGallery,{images:[{id:"image",url:"https://app.invalid/image",caption:"   "}],title:"Testbostad"}))).toContain('aria-label="Förstora Testbostad, bild 1"');
});
it("FAD-121: a lost save response permits a safe canonical retry",async()=>{
  const request=(page:string)=>new NextRequest("https://app.invalid/api/auth/saved-searches",{method:"POST",body:JSON.stringify({name:"Test",criteria:{basePath:"/lokaler",city:"Motala",page}})});
  mocks.createSearch.mockRejectedValueOnce(new Error("reply lost")).mockResolvedValueOnce({id:"same",created:false});
  const first=await POST(request("2"));expect(first.status).toBe(503);
  const second=await POST(request("5"));expect(second.status).toBe(200);expect(await second.json()).toEqual({data:{id:"same"}});
  expect(second.headers.get("cache-control")).toBe("private, no-store");expect(mocks.createSearch.mock.calls[0][0]).toEqual(mocks.createSearch.mock.calls[1][0]);
});
it("FAD-125: both unpaid preview and exact count include the shared collection state",()=>{
  const records=source("src/lib/repositories/portal-records.ts");
  expect(records).toMatch(/UNPAID_INVOICE_STATUSES\s*=\s*\[[^\]]*"COLLECTION"/);
  const summary=records.slice(records.indexOf("export async function getMyPortalSummary("));
  expect(summary).toMatch(/from\("Invoice"\)\s*\.select\("[^"]+", \{ count: "exact" \}\)\s*\.eq\("personId", personId\)\.in\("status", UNPAID_INVOICE_STATUSES\)\.eq\("hasOpenDebit", true\)/);
  expect(summary).toContain("unpaidInvoices: unpaidInvoices.data");
  expect(summary).toContain("unpaidInvoiceCount: unpaidInvoices.count");
});
it("FAD-127: same-address properties keep independent accessible detail links",async()=>{
  mocks.properties.mockResolvedValue([{id:"a",name:"Eken",address:"Testvägen",city:"Motala",unitCount:0},{id:"b",name:"Linden",address:"Testvägen",city:"Motala",unitCount:0}]);
  vi.stubGlobal("React",React);
  const html=render(await PropertiesPage());
  expect(html).toContain('href="/vara-fastigheter/a"');expect(html).toContain('href="/vara-fastigheter/b"');expect(html).toContain("i Eken");expect(html).toContain("i Linden");
});
