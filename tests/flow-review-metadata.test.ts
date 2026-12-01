import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
const source=(p:string)=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
describe("flow review metadata boundaries",()=>{
 it("uses the existing versioned mutation, and renders both metadata controls",()=>{const ui=source("src/components/admin/ListingEditor.tsx");expect(ui).toContain("updateMetadata");expect(ui).toContain("Visa som utvalt objekt på startsidan");expect(ui).toContain("canChangeCategory");expect(source("src/app/admin/listing-edit-actions.ts")).toContain('featured: z.enum(["0","1"])');});
 it("derives public city suggestions from the scoped public catalog",()=>{const ui=source("src/app/(public)/intresseanmalan/page.tsx");expect(ui).toContain("listPublicProperties()");expect(ui).toContain('listPublishedCities("RENTAL")');expect(source("src/components/PublicIntakeForm.tsx")).toContain('list:"interest-cities"');});
});
