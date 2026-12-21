import { expect, it, vi } from "vitest";

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: async () => ({ from, rpc }) }));

import { getCurrentActiveTenancy, getPublicListingBySlug, listPortalFavorites, listPublicSitemapPaths, searchPublicListings } from "@/lib/repositories/public-catalog";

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

it("FAD-163: retains the sixth and every later viewing on the listing detail", async () => {
  const viewings = Array.from({length:12},(_,i)=>({id:"viewing-"+i,startsAt:new Date(Date.UTC(2027,0,i+1)).toISOString()}));
  const q = {select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),in:vi.fn().mockReturnThis(),
    maybeSingle:vi.fn().mockResolvedValue({data:{id:"listing",slug:"sample",viewings},error:null})};
  from.mockReturnValue(q);
  const result = await getPublicListingBySlug("sample");
  expect(result?.viewings).toEqual(viewings);
  expect(result?.viewings[5].id).toBe("viewing-5");
  expect(q.eq).toHaveBeenCalledWith("slug","sample");
});

it("FAD-166: cards and favorites retain only the cover and never request detail columns or exact home counts", async () => {
  const select = vi.fn();
  const favoriteRange = vi.fn();
  const media = [{id:"plan",kind:"FLOORPLAN",url:"/api/media/annons/plan"},{id:"cover",kind:"IMAGE",url:"/api/media/annons/cover"},{id:"second",kind:"IMAGE",url:"/api/media/annons/second"},{id:"invalid",kind:"IMAGE",url:""}];
  from.mockImplementation((table:string) => {
    const data = table === "Favorite" ? [{listingId:"listing"}] : [{id:"listing",media,viewings:[{id:"private-preview"}]}];
    const query = {select:(columns:string,options?:unknown) => {select(table,columns,options);return query;},eq:()=>query,in:()=>query,order:()=>query,
      range:async(...bounds: number[])=>{if(table === "Favorite") favoriteRange(...bounds);return {data,error:null,count:table === "Favorite" ? 100 : null};},then:(resolve:(result:unknown)=>unknown)=>Promise.resolve({data,error:null}).then(resolve)};
    return query;
  });
  const result = await searchPublicListings({includeTotal:false});
  expect(result.items[0].unit.media).toEqual([media[1]]);
  expect(result.items[0].viewings).toEqual([]);
  const favorites = await listPortalFavorites("person", 2);
  expect(favoriteRange).toHaveBeenCalledWith(50, 99);
  expect(favorites.total).toBe(100);
  expect(favorites.listings[0].unit.media).toEqual([media[1]]);
  expect(favorites.unavailable).toEqual([]);
  const calls = select.mock.calls.filter(([table])=>table==="published_listing_catalog");
  expect(calls).toHaveLength(2);
  for (const [,columns,options] of calls) {
    expect(columns.split(",")).not.toContain("viewings");
    expect(columns.split(",")).not.toContain("contactEmail");
    expect(options).toBeUndefined();
  }
});

it("FAD-031: catalog rent filtering, sorting and returned amount use the same effective column",async()=>{const q={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),in:vi.fn().mockReturnThis(),gte:vi.fn().mockReturnThis(),lte:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),range:vi.fn().mockResolvedValue({data:[{id:"effective",rent:5000,unitRent:5000,media:[]}],count:1,error:null})};from.mockReturnValue(q);const result=await searchPublicListings({rentMin:5000,rentMax:5000,sort:"rent_asc"});expect(q.gte).toHaveBeenCalledWith("rent",5000);expect(q.lte).toHaveBeenCalledWith("rent",5000);expect(q.order).toHaveBeenCalledWith("rent",expect.objectContaining({ascending:true}));expect(result.items[0].rent).toBe(5000);});

it("FAD-159: nonfinite requested page size and page cannot produce an invalid database range",async()=>{const q={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),in:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),range:vi.fn().mockResolvedValue({data:[],count:0,error:null})};from.mockReturnValue(q);const result=await searchPublicListings({page:Infinity,perPage:NaN});expect(q.range).toHaveBeenCalledWith(0,11);expect(result).toMatchObject({page:1,perPage:12,totalPages:0});});


it("recovers a transport failure while reading a tenant's active lease", async () => {
  rpc.mockReset();
  rpc.mockResolvedValueOnce({ error: { message: "TypeError: fetch failed" }, data: null, status: 0 })
    .mockResolvedValueOnce({ error: null, data: [{ address: "Testgatan 1", city: "Teststad" }], status: 200 });
  await expect(getCurrentActiveTenancy()).resolves.toEqual({ address: "Testgatan 1", city: "Teststad" });
  expect(rpc.mock.calls).toEqual([["current_active_tenancy_summary"], ["current_active_tenancy_summary"]]);
});

it("does not retry a permission error or assume there is no active lease", async () => {
  rpc.mockReset();
  rpc.mockResolvedValueOnce({ error: { code: "42501" }, data: null, status: 403 });
  await expect(getCurrentActiveTenancy()).rejects.toThrow("42501");
  expect(rpc).toHaveBeenCalledOnce();
});

it("F01 matches whole literal city names before paging and deduplicates the menu", async () => {
  const { listPublishedCities } = await import("@/lib/repositories/public-catalog");
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(),
    regexIMatch: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    range: vi.fn().mockResolvedValue({ data: [], count: 0, error: null }),
    data: [{ city: " boxholm " }, { city: "Boxholm" }, { city: "  " }, { city: null }],
    error: null,
  };
  from.mockReturnValue(query);
  await searchPublicListings({ city: "  A.B (C) ", page: 1 });
  expect(query.regexIMatch).toHaveBeenCalledWith("city", String.raw`^[[:space:]]*A\.B \(C\)[[:space:]]*$`);
  expect(query.regexIMatch.mock.invocationCallOrder[0]).toBeLessThan(query.range.mock.invocationCallOrder[0]);
  expect(await listPublishedCities()).toEqual(["Boxholm"]);
});
