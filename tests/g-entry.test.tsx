import React from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { afterEach, beforeEach, it, vi, expect } from "vitest";
import { SiteHeader } from "@/components/SiteHeader";
import Interest from "@/app/(public)/intresseanmalan/page";

const state = vi.hoisted(() => ({ listing: vi.fn(), pathname: "/logga-in", next: "" }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams({next:state.next}),
  usePathname: () => state.pathname,
}));
vi.mock("@/components/Logo", () => ({Logo:()=>null}));
vi.mock("@/components/BoendeMenu", () => ({BoendeMenu:()=>null}));
vi.mock("@/lib/repositories/public-catalog", () => ({getPublicListingBySlug:state.listing}));
vi.mock("@/lib/branding", () => ({getBranding:()=>({brandSlug:"test"})}));
vi.mock("@/lib/public-intake-recovery", () => ({issueIntakeRecoveryProof:()=>"proof"}));
vi.mock("@/components/PublicIntakeForm", () => ({PublicIntakeForm:({listingSlug}:{listingSlug:string})=><form data-listing={listingSlug}/>}));
beforeEach(()=>{vi.stubGlobal("React",React);state.listing.mockReset()});
afterEach(()=>vi.unstubAllGlobals());

it.each(["/logga-in","/skapa-konto"])("F04 preserves safe destinations on %s",pathname=>{
  state.pathname=pathname;
  state.next="/annons/test/ansok?x=3&y=4";
  const markup=render(<SiteHeader user={null}/>);
  for(const path of ["/logga-in","/skapa-konto"]) expect(markup).toContain(path+"?next="+encodeURIComponent(state.next));
  state.next="//external.invalid";
  expect(render(<SiteHeader user={null}/>)).not.toContain("external.invalid");
});
it("F06 links an available rental and requires explicit general interest for missing listings",async()=>{
  const show=async(objekt?:string|string[])=>render(await Interest({searchParams:Promise.resolve({objekt})}));
  expect(await show()).toContain('data-listing=""');
  state.listing.mockResolvedValueOnce({category:"RENTAL",slug:"test",title:"Test"});
  expect(await show("test")).toContain('data-listing="test"');
  for(const objekt of ["typo","",["bad","test"],"x".repeat(201)]) {
    const markup=await show(objekt);
    expect(markup).toContain('href="/intresseanmalan"');
    expect(markup).not.toContain("<form");
  }
});
