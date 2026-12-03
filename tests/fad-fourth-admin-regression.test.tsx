import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach,beforeEach,expect,it,vi } from "vitest";
import AdminContractsPage from "@/app/admin/avtal/page";
import AdminListingPreviewPage from "@/app/admin/annonser/[id]/forhandsvisning/page";
import { ListingEditor } from "@/components/admin/ListingEditor";
import { listingTransitions } from "@/lib/state-machines";
const mocks=vi.hoisted(()=>({user:vi.fn(),contracts:vi.fn(),preview:vi.fn(),media:vi.fn(),publicListing:vi.fn(),readiness:vi.fn()}));
vi.mock("@/lib/auth",()=>({getCurrentUser:mocks.user}));
vi.mock("@/lib/repositories/admin-records",()=>({listAdminContracts:mocks.contracts,canFilterAdminPerson:vi.fn(),getAdminListingPreview:mocks.preview}));
vi.mock("@/lib/repositories/media-operations",()=>({listUnitMedia:mocks.media}));
vi.mock("@/lib/repositories/public-catalog",()=>({getPublicListingBySlug:mocks.publicListing}));
vi.mock("@/lib/repositories/rental-operations",()=>({readListingPublicationReadiness:mocks.readiness}));
vi.mock("@/app/admin/avtal/workflow-actions",()=>({changeContractStatusFormAction:vi.fn()}));
vi.mock("@/app/admin/actions",()=>({changeListingStatusAction:vi.fn()}));
vi.mock("@/app/admin/listing-edit-actions",()=>({updateListingAction:vi.fn()}));
vi.mock("@/components/admin/ActionForm",()=>({ActionForm:({children,submitLabel}:{children:React.ReactNode;submitLabel:string})=>React.createElement("form",null,children,React.createElement("button",null,submitLabel))}));
vi.mock("@/components/admin/MoveChecklistForm",()=>({MoveChecklistForm:()=>null}));
vi.mock("@/components/admin/ContractPartySigningStatus",()=>({ContractPartySigningStatus:()=>null}));
vi.mock("@/components/ui/UnsavedChangesGuard",()=>({UnsavedChangesGuard:()=>null}));
vi.mock("@/components/SessionRecoveryNotice",()=>({SessionRecoveryNotice:()=>null}));
vi.mock("next/navigation",()=>({useRouter:()=>({refresh:vi.fn()}),notFound:()=>{throw new Error("not_found");},redirect:()=>{throw new Error("redirect");}}));
beforeEach(()=>{vi.resetAllMocks();vi.stubGlobal("React",React);mocks.user.mockResolvedValue({id:"staff",organizationId:"org",permissions:["*"]});mocks.media.mockResolvedValue([]);mocks.publicListing.mockResolvedValue(null);});
afterEach(()=>vi.unstubAllGlobals());
it("FAD-035: a signed PostgREST contract renders a version-bound activation form without parsing updatedAt as a Date object",async()=>{
 mocks.contracts.mockResolvedValue({total:1,items:[{id:"contract",contractNumber:"A-1",status:"SIGNED",version:7,updatedAt:"2026-11-30T12:00:00.123456",landlordCountersignedAt:"2026-11-30T12:00:00Z",parties:[],unit:{unitNumber:"01",address:"Testvägen"},rent:5000,startDate:"2026-12-01",moveIn:null}]});
 const html=renderToStaticMarkup(await AdminContractsPage({searchParams:Promise.resolve({})}));
 expect(html).toContain("contract-activate:contract:7");
 expect(html).toMatch(/name="toStatus"[^>]*value="ACTIVE"/);
 expect(html).toContain('name="confirm"');
});
it("FAD-040: an authorized draft can be privately previewed without querying the public catalog",async()=>{
 mocks.preview.mockResolvedValue({listing:{id:"draft",slug:"hidden",title:"Privat utkast",description:"Beskrivning",status:"DRAFT",category:"RENTAL",rent:null},unit:{id:"unit",address:"Testvägen",city:"Teststad",unitNumber:"01",rent:5000}});
 const html=renderToStaticMarkup(await AdminListingPreviewPage({params:Promise.resolve({id:"draft"})}));
 expect(html).toContain("Intern förhandsvisning");expect(html).toContain("Privat utkast");expect(html).not.toContain('href="/annons/hidden"');
 expect(mocks.preview).toHaveBeenCalledWith("org","draft",null);expect(mocks.publicListing).not.toHaveBeenCalled();
 mocks.user.mockResolvedValue({id:"other",organizationId:"org",permissions:[]});mocks.preview.mockClear();
 await expect(AdminListingPreviewPage({params:Promise.resolve({id:"draft"})})).rejects.toThrow("redirect");expect(mocks.preview).not.toHaveBeenCalled();
});
it("shows the reviewed first available day after a previous tenant's last day", async () => {
  mocks.preview.mockResolvedValue({ listing: { id: "draft", slug: "hidden", title: "Ledig efter uppsägning", status: "DRAFT",
    category: "RENTAL", moveInDate: "2026-12-31T00:00:00" }, unit: { id: "unit", availableFrom: "2026-12-31T00:00:00" } });
  mocks.readiness.mockResolvedValue({ moveInDate: "2027-01-01T00:00:00" });
  const html = renderToStaticMarkup(await AdminListingPreviewPage({ params: Promise.resolve({ id: "draft" }) }));
  expect(html).toContain("2027-01-01");
  expect(html).not.toContain("2026-12-31");
});
const editorValues={title:"Rubrik",description:"Beskrivning",rent:"5000",price:"",moveInDate:"",applicationDeadline:"",contactName:"",contactEmail:"",contactPhone:""};
function renderEditor(status: string, visibility?: "visible" | "hidden" | "planned") {
 const updatedAt = "2026-11-30T12:00:00Z";
 const publicationReadiness = visibility && {
   updatedAt,
   visible: visibility === "visible",
   blockers: visibility === "hidden" ? ["Objektets status tillåter inte publik visning."] : [],
   visibleFrom: visibility === "planned" ? "2026-12-10T12:00:00" : null,
 };
 return renderToStaticMarkup(React.createElement(ListingEditor, {
   id: "listing", slug: "hidden", updatedAt, status,
   publicationReadiness: publicationReadiness || null,
   category: "RENTAL", values: editorValues, transitions: [],
 }));
}
it("FAD-040/049: published status links to the gated preview and legacy scheduling is explicitly manual",()=>{
 expect(renderEditor("PUBLISHED")).toContain("/admin/annonser/listing/forhandsvisning");expect(renderEditor("PUBLISHED")).not.toContain('href="/annons/hidden"');
 expect(renderEditor("PUBLISHED","hidden")).not.toContain('href="/annons/hidden"');
 expect(renderEditor("PUBLISHED","hidden")).toContain("Objektets status tillåter inte publik visning.");
 expect(renderEditor("PUBLISHED","visible")).toContain('href="/annons/hidden"');
 expect(renderEditor("PUBLISHED","planned")).toContain("Planerad publik synlighet från");
 expect(renderEditor("PUBLISHED","planned")).not.toContain('href="/annons/hidden"');
 expect(renderEditor("DRAFT","visible")).not.toContain('href="/annons/hidden"');
 expect(renderEditor("SCHEDULED")).toContain("Automatisk schemaläggning stöds inte.");
 expect(Object.values(listingTransitions).flat()).not.toContain("SCHEDULED");
});
