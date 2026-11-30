import { describe, expect, it } from "vitest";
import { handbookGroups, handbookReviewedOn, handbookSections } from "@/lib/resident-handbook";

describe("resident handbook",()=>{
  it("covers every promised subject with useful guidance and stable identifiers",()=>{
    expect(handbookSections.length).toBe(21);
    expect(new Set(handbookSections.map(s=>s.id)).size).toBe(21);
    expect(handbookSections.map(s=>s.id)).toEqual(expect.arrayContaining(["grannar","gemensamma","tvattstuga","avfall","brand","rokning","husdjur","balkong","renovering","vatten","skadedjur","nycklar","andrahandsuthyrning","hyra","inflyttning","utflyttning","fel","rattigheter","el","ventilation","skotsel"].filter(x=>x!=="__none")));
    for(const section of handbookSections){ expect(handbookGroups).toContain(section.group); expect(section.points.length).toBeGreaterThanOrEqual(4); }
    expect(handbookReviewedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it("preserves legal rights, verified key access and emergency safety",()=>{
    const text=JSON.stringify(handbookSections);
    expect(text).toContain("tvingande lag");
    expect(text).toContain("verifieras före planerat tillträde");
    expect(text).toContain("hyresnämndens tillstånd");
    expect(text).toContain("Gå inte ut i röken");
    expect(text).toContain("112");
    expect(text).toContain("Normalt slitage");
  });
});
