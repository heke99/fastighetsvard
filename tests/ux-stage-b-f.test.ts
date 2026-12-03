import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { AdminPagination } from "@/components/admin/AdminPagination";
import { NewListingChoices } from "@/components/admin/NewListingChoices";

const source = (path: string) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
afterEach(() => vi.unstubAllGlobals());
describe("UX stages A–F", () => {
  it("renders bounded page links and preserves filters", () => {
    vi.stubGlobal("React", React);
    const html = renderToStaticMarkup(React.createElement(AdminPagination, { page: 6, total: 600, query: { status: "open", q: "VVS" } }));
    expect([...html.matchAll(/aria-label="Sida (\d+)"/g)].map(match => match[1])).toEqual(["1","5","6","7","12"]);
    expect(html).toContain("status=open&amp;q=VVS&amp;sida=5");
    expect(html).toContain('aria-current="page"');
  });
  it("renders explicit object selection and only the rental amount initially", () => {
    vi.stubGlobal("React", React);
    const html = renderToStaticMarkup(React.createElement(NewListingChoices, { units: [{id:"unit1",label:"1201 · Storgatan",rent:"8000",price:"",title:"Storgatan",description:"Beskrivning från objektet",type:"APARTMENT"}] }));
    expect(html).toContain("Välj objekt");
    expect(html).toContain("1201 · Storgatan");
    expect(html).toContain('name="rent"');
    expect(html).not.toContain('name="price"');
  });
  it("displays the commercial category from a selected office and preserves copied text", () => {
    vi.stubGlobal("React", React);
    const html = renderToStaticMarkup(React.createElement(NewListingChoices, {
      initialUnitId: "office",
      initialTitle: "Kopierad rubrik",
      units: [{ id: "office", label: "Kontoret", rent: "8000", price: "", title: "Kontor", description: "Beskrivning", type: "OFFICE" }],
    }));
    expect(html).toMatch(/<output id="category"[^>]*>Lokal<\/output>/);
    expect(html).toContain('name="category" value="COMMERCIAL"');
    expect(html).toContain('value="Kopierad rubrik"');
    expect(html).not.toContain('<select id="category"');
  });
  it.each(["annonser","fastigheter","objekt"])("keeps the create permission in %s", route => {
    const page = source("src/app/admin/" + route + "/page.tsx");
    expect(page).toContain('vy === "ny" && canCreate');
    expect(page).toContain("creating &&");
  });
  it("preserves the organization and listing property scope for exact details", () => {
    const repo = source("src/lib/repositories/admin-records.ts");
    const listings = repo.slice(repo.indexOf("export async function listAdminListings"), repo.indexOf("export async function listAdminApplications"));
    expect(listings).toContain('.eq("organizationId", organizationId)');
    expect(listings).toContain('listingsQuery.eq("id", listingId)');
    expect(listings).toContain('listingsQuery.in("scopeUnit.propertyId", propertyIds)');
    expect(source("src/app/admin/annonser/page.tsx")).toContain('propertyScopeForPermission(user, "listings", "read")');
  });
  it("keeps the maintenance permission, canonical transition and server-side detail filter", () => {
    const page = source("src/app/admin/felanmalan/page.tsx");
    expect(page).toContain('hasPermission(user.permissions, "maintenance", "read")');
    expect(page).toContain("maintenanceTransitions[r.status]");
    expect(source("src/lib/repositories/admin-records.ts")).toContain('client.rpc("current_staff_maintenance_queue"');
    expect(source("src/lib/repositories/admin-records.ts")).toContain('...(requestId ? { requestId } : {})');
  });
  it("retains tenant report form controls and canonical upload and submit actions", () => {
    const page = source("src/app/(portal)/mina-sidor/felanmalan/ny/MaintenanceForm.tsx");
    expect(page).toContain("units.length === 1");
    expect(page).toContain("const files = selectedFiles");
    expect(page).toContain("prepareMaintenanceUploadAction");
    expect(page).toContain("createMaintenanceAction(previous, formData)");
  });
});
