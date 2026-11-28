import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
const source = (path: string) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
describe("UX stage A source contracts", () => {
  it("puts tenant shortcuts before the summary", () => {
    const page = source("src/app/(portal)/mina-sidor/page.tsx");
    expect(page.indexOf('aria-label="Vanliga ärenden"')).toBeGreaterThan(0);
    expect(page.indexOf('aria-label="Vanliga ärenden"')).toBeLessThan(page.indexOf('aria-label="Sammanfattning"'));
  });
  it("retains authorized document routes without fixed width", () => {
    const page = source("src/app/(portal)/mina-sidor/dokument/page.tsx");
    expect(page).toContain("listMyDocumentPage(page, type, search)");
    expect(source("src/lib/repositories/portal-document-catalog.ts")).toContain('rpc("current_person_document_catalog_page"');
    expect(page).toContain("doc.hasFile");
    expect(page).toContain("fil?ladda-ner=1");
    expect(page).not.toContain("min-w-[560px]");
  });
  it("gates new listing shortcut and retains target", () => {
    expect(source("src/app/admin/page.tsx")).toContain('hasOperationalPermission(user, "listings", "create")');
    expect(source("src/app/admin/annonser/page.tsx")).toContain('id="ny-annons"');
  });
  it("reports clipboard failure", () => {
    const component = source("src/components/ui/CopyValue.tsx");
    expect(component).toContain("await navigator.clipboard.writeText(value)");
    expect(component).toContain('setStatus("error")');
  });
});
