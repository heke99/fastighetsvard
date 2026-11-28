import { afterEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AdminPagination, parseAdminPage } from "@/components/admin/AdminPagination";

afterEach(() => vi.unstubAllGlobals());

describe("sidnummer i administrationen", () => {
  it("tillåter att gå vidare efter de tidigare radgränserna", () => {
    expect(parseAdminPage("3")).toBe(3);
    expect(parseAdminPage("5")).toBe(5);
  });

  it.each([undefined, "", "0", "-1", "2.5", "2e2", ["2", "3"], "50000000"])(
    "väljer första sidan för ogiltigt sidnummer %s",
    (value) => expect(parseAdminPage(value)).toBe(1),
  );

  it.each([false, true])("bevarar ärendeurval och separat meddelandesida vid dokumentnavigation=%s", documentNavigation => {
    vi.stubGlobal("React", React);
    const markup = renderToStaticMarkup(React.createElement(AdminPagination, {
      page: 2, total: 151, parameter: "meddelandesida", documentNavigation,
      query: { sida: "4", arende: "request-a", olasta: "1", frist: "overdue" },
    }));
    const links = [...markup.matchAll(/href="([^"]+)"/g)].map(match => new URL(match[1].replaceAll("&amp;", "&"), "https://example.invalid"));
    expect(links.map(link => link.searchParams.get("meddelandesida"))).toEqual(["1", "1", "2", "3", "4", "3"]);
    for (const link of links) expect(Object.fromEntries(link.searchParams)).toMatchObject({ sida: "4", arende: "request-a", olasta: "1", frist: "overdue" });
    expect(markup).toContain('aria-current="page"');
    expect(markup).toContain("Sida 2 av 4");
  });
});
