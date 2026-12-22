import { describe, expect, it } from "vitest";
import { adminBreadcrumbEntries } from "@/lib/admin-breadcrumbs";

describe("canonical administration breadcrumb routes", () => {
  it("links a signing page to the existing contract query detail", () => {
    expect(adminBreadcrumbEntries("/admin/avtal/contract-a/signering")).toEqual([
      { label: "Översikt", href: "/admin" }, { label: "Avtal", href: "/admin/avtal" },
      { label: "Detaljer", href: "/admin/avtal?avtal=contract-a" },
      { label: "Signeringsunderlag", href: "/admin/avtal/contract-a/signering" },
    ]);
  });
  it("links a listing preview to its canonical editor", () => {
    expect(adminBreadcrumbEntries("/admin/annonser/listing-a/forhandsvisning")[2].href).toBe("/admin/annonser?hantera=listing-a");
  });
  it("preserves list filters and paging when leaving a query detail", () => {
    expect(adminBreadcrumbEntries("/admin/felanmalan", "arende=a&status=all&q=prov&sida=3&sidstorlek=25")[1].href).toBe("/admin/felanmalan?status=all&q=prov&sida=3&sidstorlek=25");
  });
  it("keeps existing person/application pages and named create/import routes", () => {
    expect(adminBreadcrumbEntries("/admin/hyresgaster/person-a")[2]).toEqual({ label: "Personkort", href: "/admin/hyresgaster/person-a" });
    expect(adminBreadcrumbEntries("/admin/ansokningar/application-a")[2].href).toBe("/admin/ansokningar/application-a");
    expect(adminBreadcrumbEntries("/admin/hyresgaster/ny")[2].href).toBe("/admin/hyresgaster/ny");
    expect(adminBreadcrumbEntries("/admin/hyresgaster/import", "", ["persons:read","imports:create"])[2].label).toBe("Import");
  });
  it("K130 keeps imports usable without person register rights", () => {
    const path = "/admin/hyresgaster/import";
    expect(adminBreadcrumbEntries(path, "", ["imports:create"]).map(item => item.href)).toEqual(["/admin", path]);
    expect(adminBreadcrumbEntries(path, "", ["imports:*", "persons:read"]).map(item => item.href)).toEqual(["/admin","/admin/hyresgaster",path]);
  });
  it("K92 uses the contact import route and only links to permitted parent pages", () => {
    const path = "/admin/hyresgaster/import/kontakter";
    const trail = (permissions: string[]) => adminBreadcrumbEntries(path, "", permissions).map(entry => entry.label);
    expect(trail(["imports:contacts"])).toEqual(["Översikt", "Kontaktimport"]);
    expect(trail(["persons:read", "imports:contacts"])).toEqual(["Översikt", "Hyresgäster och personer", "Kontaktimport"]);
    expect(trail(["*"])).toEqual(["Översikt", "Hyresgäster och personer", "Import", "Kontaktimport"]);
    expect(adminBreadcrumbEntries("/admin/meddelanden/leveranser").at(-1)?.label).toBe("Leveranshistorik för portalmejl");
    expect(adminBreadcrumbEntries("/admin/meddelanden/prov").at(-1)?.label).toBe("Prova ett utskick");
    expect(adminBreadcrumbEntries("/admin/hyresgaster/kontakter").at(-1)?.label).toBe("Personkort");
  });
  it("labels copied drafts and removes only creation state from their back link", () => {
    const entries = adminBreadcrumbEntries("/admin/annonser", "vy=ny&kopiera=a&status=DRAFT&sida=2");
    expect(entries[1].href).toBe("/admin/annonser?status=DRAFT&sida=2");
    expect(entries[2].label).toBe("Kopiera till utkast");
    expect(adminBreadcrumbEntries("/admin")).toEqual([]);
  });
});
