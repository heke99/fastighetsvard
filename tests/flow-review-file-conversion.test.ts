import {describe,it,expect} from "vitest";
import {listingFileAccept,needsListingConversion,convertListingFile} from "@/lib/listing-file-conversion";
describe("listing file conversion admission",()=>{
 it("accepts PDFs only in the floorplan picker and explicitly offers HEIC",()=>{expect(listingFileAccept("FLOORPLAN")).toContain("application/pdf");expect(listingFileAccept("IMAGE")).not.toContain("application/pdf");expect(listingFileAccept("IMAGE")).toContain(".heic");});
 it("recognizes missing browser MIME via extension",()=>{expect(needsListingConversion(new File(["x"],"photo.HEIC"))).toBe(true);expect(needsListingConversion(new File(["x"],"floor.PDF"))).toBe(true);});
 it("rejects a PDF offered as an ordinary image before loading the parser",async()=>{await expect(convertListingFile(new File(["x"],"plan.pdf"),"IMAGE",12)).rejects.toThrow("planritningar");});
 it("leaves a supported image unchanged",async()=>{const image=new File(["x"],"photo.png",{type:"image/png"});expect(await convertListingFile(image,"IMAGE",12)).toEqual([image]);});
});
