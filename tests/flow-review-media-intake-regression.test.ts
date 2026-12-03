import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const source = (path: string) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
describe("flow review: media and public intake", () => {
  it("offers a retry instead of a broken preview and explains shared media", () => {
    const ui = source("src/components/admin/ListingMediaManager.tsx");
    expect(ui).toContain("onError={() => setFailed(true)}");
    expect(ui).toContain("Försök visa bilden igen");
    expect(ui).toContain("onClick={() => setFailed(false)}");
    expect(ui).toContain("inklusive publicerade annonser");
  });
  it("retains intake data across transport failures and prevents pending edits", () => {
    const ui = source("src/components/PublicIntakeForm.tsx");
    expect(ui).toContain("ref={preserveControlledForm}");
    expect(ui).toContain('useActionState(kind==="maintenance"?submitGuestMaintenance:submitGuestInterest');
    expect(ui).toContain('fieldset disabled={submitting || checking || recovered?.status === "error"}');
    expect(ui).toContain("UnsavedChangesGuard dirty={dirty} busy={submitting}");
  });
  it("lets administrators filter the maximum accepted interest budget", () => {
    expect(source("src/app/admin/intresseanmalningar/page.tsx")).toContain('max="1000000" defaultValue={budget}');
  });
});
