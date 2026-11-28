import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { PortalNav } from "@/app/(portal)/mina-sidor/PortalNav";

vi.mock("next/navigation", () => ({ usePathname: () => "/mina-sidor" }));
afterEach(() => vi.unstubAllGlobals());

it("keeps invoices and maintenance history in the navigation after a tenancy ends", () => {
  vi.stubGlobal("React", React);
  const html = renderToStaticMarkup(React.createElement(PortalNav, { isTenant: false }));
  expect(html).toContain('href="/mina-sidor/fakturor"');
  expect(html).toContain('href="/mina-sidor/felanmalan"');
  expect(html).not.toContain('href="/mina-sidor/boende"');
});
