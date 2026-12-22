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
