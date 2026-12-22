import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { generateMetadata } from "@/app/(public)/annons/[slug]/page";
import FavoritesPage from "@/app/(portal)/mina-sidor/favoriter/page";
import { ApplicationOffer } from "@/app/(portal)/mina-sidor/ansokningar/ApplicationOffer";
import { WithdrawApplicationForm } from "@/app/(portal)/mina-sidor/ansokningar/[id]/WithdrawApplicationForm";
import { WorkOrderSummary } from "@/components/admin/WorkOrderSummary";
import { AdminPagination } from "@/components/admin/AdminPagination";
import { formatStockholmDateTimeInput, parseStockholmDateTime } from "@/lib/stockholm-time";
import { apiKeyStatus } from "@/lib/api/key-status";
import { parseApiKeyRestrictions } from "@/lib/api/key-restrictions";
import { invoiceBalance } from "@/lib/invoice-money";
import { parseWorkReport } from "@/lib/work-report";
const mocks=vi.hoisted(()=>({listing:vi.fn(),favorites:vi.fn()}));
vi.mock("@/lib/auth",()=>({getCurrentUser:async()=>({personId:"person"})}));
vi.mock("@/lib/repositories/public-catalog",()=>({getPublicListingBySlug:mocks.listing,listPortalFavorites:mocks.favorites,getCurrentActiveApplicationId:vi.fn(),getCurrentActiveTenancy:vi.fn(),isFavoriteListing:vi.fn()}));
vi.mock("@/lib/repositories/portal-records",()=>({listMyViewingBookings:vi.fn()}));
vi.mock("@/components/FavoriteButton",()=>({FavoriteButton:({listingId,removeOnly}:{listingId:string;removeOnly?:boolean})=>React.createElement("button",{"data-listing":listingId},removeOnly?"Ta bort":"Spara")}));
vi.mock("@/app/(portal)/mina-sidor/ansokningar/OfferResponseForm",()=>({OfferResponseForm:({offerId}:{offerId:string})=>React.createElement("button",null,offerId)}));
vi.mock("@/app/(portal)/mina-sidor/ansokningar/actions",()=>({withdrawApplicationAction:vi.fn()}));
const source=(p:string)=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();vi.clearAllMocks();});
const render=(element:React.ReactElement)=>{vi.stubGlobal("React",React);return renderToStaticMarkup(element);};

it("FAD-055: listing-specific metadata normalizes blanks and hides missing listings",async()=>{
  mocks.listing.mockResolvedValueOnce({title:"  Eken  ",seoTitle:" ",seoDescription:"  Två\n rum  ",description:"Fallback"});
  expect(await generateMetadata({params:Promise.resolve({slug:"eken"})})).toMatchObject({title:"Eken",description:"Två rum",alternates:{canonical:"/annons/eken"}});
  mocks.listing.mockResolvedValueOnce(null);
  expect(await generateMetadata({params:Promise.resolve({slug:"hidden"})})).toEqual({robots:{index:false}});
});
it("FAD-061: unpublished favorites remain removable without empty listing grid",async()=>{
  mocks.favorites.mockResolvedValue({listings:[],unavailable:[{ id:"hidden-id", label:"Tidigare publik rubrik" }],total:1});
  vi.stubGlobal("React",React);
  const html=render(await FavoritesPage({searchParams:Promise.resolve({})}));
  expect(html).toContain("Tidigare publik rubrik");
  expect(html).toContain('data-listing="hidden-id"');
  expect(html).toContain("Otillgängliga favoriter");
  expect(html).not.toContain("grid gap-5 sm:grid-cols-2");
});
it("FAD-073: PostgREST offset and UTC local booking round trip",()=>{
  expect(formatStockholmDateTimeInput("2026-07-01 10:30:00+00")).toBe("2026-07-01T12:30");
  expect(parseStockholmDateTime("2026-07-01T12:30")?.toISOString()).toBe("2026-07-01T10:30:00.000Z");
  expect(()=>parseStockholmDateTime("2026-10-25T02:30")).toThrow();
});
const order={orderNumber:"1",title:"Testorder",status:"DONE",priority:"NORMAL",description:"Test",createdAt:"2026-11-30T12:00:00Z",timeReported:1.5,cost:123.49,materialsUsed:"Tätningslist",notes:"Kontrollerad dörr"};
it("FAD-076: admin review contains submitted materials and contractor comments",()=>{
  const html=render(React.createElement(WorkOrderSummary,{order}));
  expect(html).toContain("Tätningslist");expect(html).toContain("Kontrollerad dörr");expect(html).toContain("Inskickad arbetsrapport");
});
it("FAD-077: portal invitation is tied to an existing active supplier and account absence",()=>{
  const page=source("src/app/admin/entreprenorer/page.tsx");
  expect(page).toContain("canAddAccount && supplier.isActive && supplier.users.length === 0");
  expect(page).toContain('name="supplierId" value={supplier.id}');
  expect(page).toContain("action={addSupplierPortalAccountAction}");
});
it("FAD-084: withdrawal binds exact application ID and explicitly confirms the operation",()=>{
  const html=render(React.createElement(WithdrawApplicationForm,{applicationId:"application-a",initialOperationId:"911ca320-2eb8-44c1-8c56-b09e0fc27411"}));
  expect(html).toContain('name="applicationId" value="application-a"');expect(html).toContain("Bekräfta återkallelse");
});
it("FAD-089: subtracts cents exactly across fractional values",()=>{
  expect(invoiceBalance("100.01","99.99")).toBe(0.02);
  expect(invoiceBalance("0.30","0.20")).toBe(0.1);
  expect(invoiceBalance("0.01","0.02")).toBe(-0.01);
});
it("FAD-098: listing administration keeps filters and page size after first 100 rows",()=>{
  const page=source("src/app/admin/annonser/page.tsx");
  expect(page).toContain("(page - 1) * pageSize");expect(page).toContain("total={total} query={filters}");
  const html=render(React.createElement(AdminPagination,{page:3,total:251,pageSize:50,query:{status:"PUBLISHED",kategori:"RENTAL"}}));
  expect(html).toContain("101–150 av 251");expect(html).toContain("status=PUBLISHED&amp;kategori=RENTAL");
});
it("FAD-102: person administration paginates beyond 200 and retains protected-only search",()=>{
  const page=source("src/app/admin/hyresgaster/page.tsx");
  expect(page).toContain("(page - 1) * pageSize");expect(page).toContain("protectedOnly ? { skyddade:");
  const html=render(React.createElement(AdminPagination,{page:5,total:251,pageSize:50,query:{q:"Test",skyddade:"1"}}));
  expect(html).toContain("201–250 av 251");expect(html).toContain("q=Test&amp;skyddade=1");
});
it("FAD-106: application history links to the scoped portal detail, not the public listing",()=>{
  const page=source("src/app/(portal)/mina-sidor/ansokningar/page.tsx");
  expect(page).toContain('href={`/mina-sidor/ansokningar/${app.id}`}');
  expect(page).not.toContain('href={`/annons/${app.listing.slug}`}');
});
it("FAD-118: search filter submission includes selected sort",()=>{
  expect(source("src/components/ListingSearch.tsx")).toContain('type="hidden" name="sort" value={params.sort}');
});
it("FAD-169: the application detail uses the shared main-applicant offer response",()=>{
  const page=source("src/app/(portal)/mina-sidor/ansokningar/[id]/page.tsx");
  expect(page).toContain('detail.isMainApplicant && detail.status === "OFFER_SENT"');
  expect(page).toContain("<ApplicationOffer offer={offer} isInternalTransfer={isInternalTransfer}");
});
it("FAD-170: machine-readable deadline identifies an actual UTC instant and Swedish time",()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date("2026-11-30T12:00:00Z"));
  const html=render(React.createElement(ApplicationOffer,{offer:{id:"offer",status:"SENT",expiresAt:"2026-12-01 13:30:00",offeredStartDate:"2027-01-01",offeredRent:5000}}));
  expect(html).toMatch(/datetime="2026-12-01T13:30:00.000Z"/i);
  expect(html).toContain("14:30");
});
it("FAD-180: malformed expiry fails closed and zone-less database expiry is UTC",()=>{
  const now=Date.parse("2026-11-30T12:00:00Z");
  expect(apiKeyStatus({isActive:true,expiresAt:"2026-11-30 12:00:00"},now)).toBe("expired");
  expect(apiKeyStatus({isActive:true,expiresAt:"2026-11-30 12:00:01"},now)).toBe("active");
  expect(apiKeyStatus({isActive:true,expiresAt:""},now)).toBe("expired");
  expect(apiKeyStatus({isActive:true,expiresAt:"invalid"},now)).toBe("expired");
});
it("FAD-183: rejects unknown scopes and invalid IP restrictions without broadening access",()=>{
  expect(()=>parseApiKeyRestrictions("persons:read,*")).toThrow();
  expect(()=>parseApiKeyRestrictions("persons:read","192.0.2.1/24")).toThrow();
  expect(parseApiKeyRestrictions("persons:read, persons:read","192.0.2.1,2001:db8::1")).toEqual({scopes:["persons:read"],allowedIps:["192.0.2.1","2001:db8::1"]});
});
it("FAD-184: contractor cost retains öre from input through rendered approval summary",()=>{
  const form=new FormData();form.set("timeReported","1,5");form.set("cost","123,49");
  expect(parseWorkReport(form)).toMatchObject({timeReported:1.5,cost:123.49});
  expect(render(React.createElement(WorkOrderSummary,{order}))).toContain("123,49 kr");
});
