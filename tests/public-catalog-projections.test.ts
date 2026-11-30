import { expect, it, vi } from "vitest";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({ from }) }));

import { listPublicSitemapPaths, searchPublicListings } from "@/lib/repositories/public-catalog";

it("uses lightweight projections for search cards and sitemap entries", async () => {
  const projections: string[] = [];
  from.mockImplementation((table: string) => {
    const query = {
      select: vi.fn((columns: string) => { projections.push(columns); return query; }),
      eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockImplementation(() => Promise.resolve({
        data: table === "public_property_catalog" ? [{ id: "property A" }, { id: "property B" }] :
          projections.at(-1) === "slug" ? [{ slug: "sample" }] : [],
        count: 0,
        error: null,
      })),
    };
    return query;
  });
  await searchPublicListings({ page: 1 });
  expect(projections[0].split(",")).not.toContain("viewings");
  expect(projections[0].split(",")).not.toContain("contactEmail");
  expect(await listPublicSitemapPaths()).toEqual([
    "/annons/sample", "/vara-fastigheter/property%20A", "/vara-fastigheter/property%20B",
  ]);
  expect(projections.slice(1)).toEqual(["slug", "id"]);
});
