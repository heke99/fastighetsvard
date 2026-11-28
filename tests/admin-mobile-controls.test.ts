import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { AdminNav } from "@/app/admin/AdminNav";
import { DangerActionForm } from "@/components/admin/DangerActionForm";

vi.mock("next/navigation", () => ({ usePathname: () => "/admin" }));
afterEach(() => vi.unstubAllGlobals());

it("renders an in-flow admin menu with a collapsed accessible toggle", () => {
  vi.stubGlobal("React", React);
  const html = renderToStaticMarkup(React.createElement(AdminNav, { permissions: [] }));
  expect(html).toContain('aria-expanded="false"');
  expect(html).toContain('aria-controls="admin-navigation"');
  expect(html).not.toMatch(/\bfixed\b/);
});

it("renders destructive actions as a button with no submission before confirmation", () => {
  vi.stubGlobal("React", React);
  const html = renderToStaticMarkup(React.createElement(DangerActionForm, {
    action: vi.fn(), label: "Ta bort", confirmTitle: "Radera filen?",
    confirmDescription: "Den tas bort från samtliga annonser.", fields: { mediaId: "file" },
  }));
  expect(html).toContain('type="button"');
  expect(html).not.toContain("<form");
});
