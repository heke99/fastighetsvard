import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const source = (path: string) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
describe("flow review: announcement and rental application safeguards", () => {
  it("requires confirmation and clears object-specific values and selected files on a switch", () => {
    const picker = source("src/components/admin/NewListingChoices.tsx");
    const choose = picker.slice(picker.indexOf("function choose("), picker.indexOf("useEffect(() =>"));
    expect(choose).toContain("if (nextId === unitId) return");
    expect(choose.indexOf("window.confirm")).toBeLessThan(choose.indexOf("uploadSelection?.clear()"));
    expect(choose).toContain("touched.current.clear()");
    expect(choose).toContain("setRent(unit?.rent");
    expect(choose).toContain("setDescription(unit?.description");
    expect(source("src/components/admin/ListingUploadForm.tsx")).toContain("clear: () => { setFiles([]); setDuplicates([]); setUploadStates(new Map());");
  });
  it("does not opt existing tenants into termination of their old tenancy by default", () => {
    expect(source("src/app/(public)/annons/[slug]/ansok/ApplicationForm.tsx")).toContain("const [internalTransfer, setInternalTransfer] = useState(false)");
  });
  it("exposes the actual public listing separately from the admin preview", () => {
    const editor = source("src/components/admin/ListingEditor.tsx");
    expect(editor).toContain("Öppna publik annons");
    expect(editor).toContain("encodeURIComponent(slug)");
  });
});
