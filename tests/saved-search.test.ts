import { describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/auth/saved-searches/route";
import { changeSavedSearchCategory, describeSavedSearch, normalizeSavedSearch, savedSearchHref, savedSearchReceiptId } from "@/lib/saved-search";
import { sha256 } from "@/lib/crypto";
import { createMySavedSearch } from "@/lib/repositories/portal-records";
import { NextRequest } from "next/server";

const { upsert, select, readExisting, scopedFilters } = vi.hoisted(() => {
  const select = vi.fn();
  const readExisting = vi.fn();
  const scopedFilters = vi.fn();
  return { select, readExisting, scopedFilters, upsert: vi.fn(() => ({ select })) };
});

vi.mock("@/lib/auth", () => ({
  getCurrentUser: async () => ({ personId: "person-1", organizationId: "org-1" }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({ from: () => ({
    upsert,
    select: () => {
      const q = { eq: (key:string,value:unknown) => { scopedFilters(key,value); return q; }, maybeSingle: readExisting };
      return q;
    },
  }) }),
}));

describe("saved listing searches", () => {
  it("distinguishes categories and sort orders using Swedish labels", () => {
    expect(describeSavedSearch({ basePath: "/parkering", city: "Motala", sort: "rent_asc", elevator: "1" }))
      .toBe("Sökningen är inte längre tillgänglig");
    expect(describeSavedSearch({ basePath: "/till-salu", city: "Motala", sort: "price_desc", elevator: "1" }))
      .toBe("Sökningen är inte längre tillgänglig");
  });

  it("FAD-172: labels active filters, Swedish currency, area and sort without internal keys", () => {
    const text = describeSavedSearch({basePath:"/lediga-bostader",rentMax:"8000",areaMin:"45",balcony:"1",sort:"rent_asc"});
    expect(text.replace(/\s/gu," ")).toBe("Hyresbostäder · Hyra till: 8 000 kr · Minsta yta: 45 m² · Balkong · Lägsta hyra först");
    expect(text).not.toContain("rentMax");
  });
  it("FAD-234: equivalent amount representations and irrelevant fields normalize to one identity", () => {
    expect(normalizeSavedSearch({basePath:"/lokaler",rentMax:"08000.00",sort:"latest",page:"9",student:"1"}))
      .toEqual(normalizeSavedSearch({basePath:"/lokaler",rentMax:"8000"}));
  });
  it("drops page, default sort and irrelevant filters before recreating a legacy link", () => {
    const criteria = normalizeSavedSearch({
      basePath: "/lokaler", city: " Vadstena ", student: "1", sort: "latest", page: "3", extra: "ignored",
    });
    expect(criteria).toEqual({ basePath: "/lokaler", city: "Vadstena" });
    expect(savedSearchHref(criteria)).toBe("/lokaler?city=Vadstena");
  });

  it("uses the same conflict key for repeated saves with reordered criteria", async () => {
    const id = sha256(JSON.stringify(["org-1","person-1",{basePath:"/lokaler",q:"lager",city:"Vadstena"}]));
    select.mockResolvedValueOnce({ data: [{ id }], error: null });
    select.mockResolvedValueOnce({ data: [], error: null });
    readExisting.mockResolvedValueOnce({data:{id,criteria:{city:"Vadstena",q:"lager",basePath:"/lokaler"}},error:null});
    const request = (criteria: Record<string, string>) => new NextRequest(
      "https://example.test/api/auth/saved-searches",
      { method: "POST", body: JSON.stringify({ name: "Min sökning", criteria }) },
    );
    const first = await POST(request({ city: "Vadstena", basePath: "/lokaler", q: "lager" }));
    const replay = await POST(request({ q: "lager", basePath: "/lokaler", city: "Vadstena", page: "2" }));
    expect(first.status).toBe(201);
    expect(replay.status).toBe(200);
    expect(await first.json()).toEqual(await replay.json());
    expect(upsert).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        emailAlerts: false,
        criteria: { basePath: "/lokaler", q: "lager", city: "Vadstena" },
      }),
      { onConflict: "id", ignoreDuplicates: true },
    );
  });
});

it("FAD221: switching categories removes hidden housing filters permanently",()=>{
  const commercial=changeSavedSearchCategory({basePath:"/lediga-bostader",rooms:"2",floorMin:"1",balcony:"1",city:"Motala"},"/lokaler");
  expect(commercial).toEqual({basePath:"/lokaler",city:"Motala"});
  expect(changeSavedSearchCategory(commercial,"/lediga-bostader")).toEqual({basePath:"/lediga-bostader",city:"Motala"});
  expect(normalizeSavedSearch({rooms:"0",floorMin:"1.5"})).toEqual({basePath:"/lediga-bostader"});
  expect(normalizeSavedSearch({rooms:"2.5",floorMin:"-1"})).toMatchObject({rooms:"2.5",floorMin:"-1"});
});
it("FAD234: direct persistence callers receive the same canonical identity", async()=>{
  select.mockResolvedValueOnce({data:[],error:null}).mockResolvedValueOnce({data:[],error:null});
  const base={organizationId:"org-1",personId:"person-1",name:"Test"};
  const canonical={basePath:"/lokaler",city:"Motala",rentMax:"8000"};
  const id=sha256(JSON.stringify([base.organizationId,base.personId,canonical]));
  readExisting.mockResolvedValueOnce({data:{id,criteria:canonical},error:null}).mockResolvedValueOnce({data:{id,criteria:canonical},error:null});
  const a=await createMySavedSearch({...base,criteria:{basePath:"/lokaler",rentMax:"08000.00",city:"Motala"}});
  const b=await createMySavedSearch({...base,criteria:{city:"Motala",rentMax:"8000",basePath:"/lokaler",rooms:"4"}});
  expect(a).toEqual(b);
});
it("FAD121: a missing, contradictory or malformed save receipt is not a success",async()=>{
  for(const data of [null,[{id:"unrelated"}]]){
    select.mockResolvedValueOnce({data,error:null});
    await expect(createMySavedSearch({organizationId:"org-1",personId:"person-1",name:"Test",criteria:{}})).rejects.toThrow("kunde inte bekräftas");
  }
  for(const value of [null,{}, {id:" "},{id:"../other"},{id:1}]) expect(savedSearchReceiptId(value)).toBeUndefined();
  expect(savedSearchReceiptId({id:"saved-search"})).toBe("saved-search");
});

it("FAD121/234: ignored insert conflicts require a matching scoped existing search",async()=>{
  const base={organizationId:"org-1",personId:"person-1",name:"Test",criteria:{basePath:"/lokaler",city:"Motala"}};
  const id=sha256(JSON.stringify([base.organizationId,base.personId,base.criteria]));
  for(const existing of [null,{id,criteria:{basePath:"/lokaler",city:"Other"}}]){
    select.mockResolvedValueOnce({data:[],error:null});
    readExisting.mockResolvedValueOnce({data:existing,error:null});
    await expect(createMySavedSearch(base)).rejects.toThrow("kunde inte bekräftas");
  }
  select.mockResolvedValueOnce({data:[],error:null});
  readExisting.mockResolvedValueOnce({data:{id,criteria:{city:"Motala",basePath:"/lokaler"}},error:null});
  await expect(createMySavedSearch(base)).resolves.toEqual({id,created:false});
  expect(scopedFilters).toHaveBeenCalledWith("organizationId","org-1");
  expect(scopedFilters).toHaveBeenCalledWith("personId","person-1");
  expect(scopedFilters).toHaveBeenCalledWith("id",id);
});
