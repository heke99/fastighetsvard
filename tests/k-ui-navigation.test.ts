import { SYSTEM_ROLE_BY_SLUG, hasPermission } from "@/lib/permissions";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { AdminNav } from "@/app/admin/AdminNav";
import { adminBreadcrumbEntries } from "@/lib/admin-breadcrumbs";
import { validSearchRange } from "@/lib/saved-search";

vi.mock("next/navigation", () => ({ usePathname: () => "/admin/omflyttningar" }));
afterEach(() => vi.unstubAllGlobals());
function menu(permissions: string[], propertyPermissions: {propertyId: string; permissions: string[]}[] = []) {
  vi.stubGlobal("React", React);
  return renderToStaticMarkup(React.createElement(AdminNav, { permissions, propertyPermissions }));
}

it("K67 hides general interests for property-scoped application readers", () => {
  const local = menu([], [{propertyId:"p", permissions:["applications:read"]}]);
  expect(local).toContain("/admin/ansokningar");
  expect(local).not.toContain("/admin/intresseanmalningar");
  expect(local).not.toContain("/admin/sok");
  expect(menu(["applications:*"])).toContain("/admin/intresseanmalningar");
  expect(menu([], [{propertyId:"p", permissions:["listings:read"]}])).toContain("/admin/sok");
});
it("K68 K69 only exposes usable report, search and settings routes", () => {
  const reports = menu(["reports:read"]);
  expect(reports).toContain("Uppföljning");
  expect(reports).not.toContain("/admin/sok");
  expect(reports).not.toContain("/admin/installningar");
  expect(menu(["suppliers:read"])).toContain("/admin/installningar");
  expect(menu(["integrations:read"])).toContain("/admin/integrationer");
});
it("K17 K92 show the active transfer link and name both routes", () => {
  expect(menu(["contracts:read"])).toMatch(/aria-current="page"[^>]*omflyttningar|omflyttningar[^>]*aria-current="page"/);
  expect(menu(["reports:read"])).not.toContain("/admin/omflyttningar");
  expect(adminBreadcrumbEntries("/admin/omflyttningar").at(-1)?.label).toBe("Interna omflyttningar");
  expect(adminBreadcrumbEntries("/admin/intresseanmalningar").at(-1)?.label).toBe("Intresseanmälningar");
});
it("K76 validates money precision before saving", () => {
  expect(validSearchRange({rentMax:"7200.125"})).toBe(false);
  expect(validSearchRange({rentMin:"7200.12", rentMax:"8200"})).toBe(true);
});


it("K65 provides a separate inspection workspace to inspectors without expanding termination access", () => {
  const inspector = menu(SYSTEM_ROLE_BY_SLUG.get("inspector")!.permissions);
  expect(inspector).toContain("/admin/besiktningar");
  expect(inspector).not.toContain("/admin/uppsagningar");
  expect(menu(["contracts:read"])).not.toContain("/admin/besiktningar");
  expect(menu(["*"])).toContain("/admin/besiktningar");
  expect(adminBreadcrumbEntries("/admin/besiktningar").at(-1)?.label).toBe("Mina besiktningar");
});
it("K66 leaves viewings with sales and applications and offers with leasing", () => {
  const sales = SYSTEM_ROLE_BY_SLUG.get("sales-manager")!.permissions;
  const leasing = SYSTEM_ROLE_BY_SLUG.get("leasing-agent")!.permissions;
  expect(menu(sales)).toContain("/admin/visningar");
  expect(menu(sales)).not.toContain("/admin/ansokningar");
  expect(hasPermission(sales, "offers", "create")).toBe(false);
  expect(menu(leasing)).toContain("/admin/ansokningar");
  expect(hasPermission(leasing, "offers", "create")).toBe(true);
  expect(hasPermission([...sales,...leasing], "offers", "create")).toBe(true);
});
