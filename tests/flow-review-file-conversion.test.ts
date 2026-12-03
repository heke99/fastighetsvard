import {afterEach,describe,it,expect,vi} from "vitest";
import {listingFileAccept,needsListingConversion,convertListingFile,prepareListingFiles} from "@/lib/listing-file-conversion";

const pdf = vi.hoisted(() => ({ getDocument: vi.fn() }));
vi.mock("pdfjs-dist", () => ({ GlobalWorkerOptions: {}, getDocument: pdf.getDocument }));

afterEach(() => {
  pdf.getDocument.mockReset();
  vi.unstubAllGlobals();
});

describe("listing file conversion admission",()=>{
 it("accepts PDFs only in the floorplan picker and explicitly offers HEIC",()=>{expect(listingFileAccept("FLOORPLAN")).toContain("application/pdf");expect(listingFileAccept("IMAGE")).not.toContain("application/pdf");expect(listingFileAccept("IMAGE")).toContain(".heic");});
 it("recognizes missing browser MIME via extension",()=>{expect(needsListingConversion(new File(["x"],"photo.HEIC"))).toBe(true);expect(needsListingConversion(new File(["x"],"floor.PDF"))).toBe(true);});
 it("rejects a PDF offered as an ordinary image before loading the parser",async()=>{await expect(convertListingFile(new File(["x"],"plan.pdf"),"IMAGE",12)).rejects.toThrow("planritningar");});
 it("leaves a supported image unchanged",async()=>{const image=new File(["x"],"photo.png",{type:"image/png"});expect(await convertListingFile(image,"IMAGE",12)).toEqual([image]);});

 it("keeps valid files before and after a failed conversion in selection order",async()=>{
  const first=new File(["a"],"first.png",{type:"image/png"});
  const second=new File(["b"],"second.jpeg",{type:"image/jpeg"});
  const wrongPicker=new File(["pdf"],"drawing.pdf",{type:"application/pdf"});
  const unsupported=new File(["text"],"note.txt",{type:"text/plain"});
  expect(await prepareListingFiles([first,wrongPicker,second,unsupported],"IMAGE",4)).toEqual({
   files:[first,second],
   rejected:[
    {name:"drawing.pdf",reason:"PDF-filer kan endast läggas till som planritningar."},
    {name:"note.txt",reason:"Filformatet stöds inte. Välj JPG, PNG, WebP eller AVIF."},
   ],
  });
 });

 it("lets the next valid file use a remaining slot after an invalid one and names the overflow",async()=>{
  const empty=new File([],"empty.png",{type:"image/png"});
  const allowed=new File(["a"],"allowed.png",{type:"image/png"});
  const overflow=new File(["b"],"overflow.png",{type:"image/png"});
  expect(await prepareListingFiles([empty,allowed,overflow],"FLOORPLAN",1)).toEqual({
   files:[allowed],
   rejected:[
    {name:"empty.png",reason:"Filen är tom."},
    {name:"overflow.png",reason:"Urvalet rymmer högst 12 bilder och PDF-sidor totalt."},
   ],
  });
 });
});

describe("floor plan PDF failures after parsing", () => {
  const file = new File(["synthetic pdf"], "drawing.pdf", { type: "application/pdf" });

  it("localizes a failure while fetching a page from an opened PDF", async () => {
    const getPage = vi.fn().mockRejectedValue(new Error("Corrupt page tree"));
    const destroy = vi.fn();
    pdf.getDocument.mockReturnValue({ promise: Promise.resolve({ numPages: 1, getPage }), destroy });

    await expect(convertListingFile(file, "FLOORPLAN", 12)).rejects.toThrow("PDF-filen kunde inte läsas. Välj en giltig PDF-fil.");
    expect(getPage).toHaveBeenCalledWith(1);
    expect(destroy).toHaveBeenCalledOnce();
  });

  it("localizes a renderer failure and releases the canvas and document", async () => {
    const canvas = { width: 0, height: 0, getContext: vi.fn().mockReturnValue({}) };
    vi.stubGlobal("document", { createElement: vi.fn().mockReturnValue(canvas) });
    const page = {
      getViewport: vi.fn().mockReturnValue({ width: 64, height: 48 }),
      render: vi.fn(() => ({ promise: Promise.reject(new Error("Invalid image stream")) })),
      cleanup: vi.fn(),
    };
    const destroy = vi.fn();
    pdf.getDocument.mockReturnValue({ promise: Promise.resolve({ numPages: 1, getPage: async () => page }), destroy });

    await expect(convertListingFile(file, "FLOORPLAN", 12)).rejects.toThrow("PDF-filen kunde inte läsas. Välj en giltig PDF-fil.");
    expect(page.render).toHaveBeenCalledOnce();
    expect(page.cleanup).toHaveBeenCalledOnce();
    expect(destroy).toHaveBeenCalledOnce();
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
  });

  it("keeps the explicit size and page limit errors", async () => {
    const getPage = vi.fn().mockResolvedValue({ getViewport: () => ({ width: 0, height: 48 }) });
    pdf.getDocument.mockReturnValue({ promise: Promise.resolve({ numPages: 1, getPage }), destroy: vi.fn() });
    await expect(convertListingFile(file, "FLOORPLAN", 12)).rejects.toThrow("PDF-sidan har ogiltig storlek.");
    await expect(convertListingFile(file, "FLOORPLAN", 0)).rejects.toThrow("PDF-filen har fler sidor än det finns lediga filplatser (högst 12 totalt).");
    expect(getPage).toHaveBeenCalledOnce();
  });
});
