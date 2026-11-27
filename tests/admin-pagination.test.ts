import { describe, expect, it } from "vitest";
import { parseAdminPage } from "@/components/admin/AdminPagination";

describe("sidnummer i administrationen", () => {
  it("tillåter att gå vidare efter de tidigare radgränserna", () => {
    expect(parseAdminPage("3")).toBe(3);
    expect(parseAdminPage("5")).toBe(5);
  });

  it.each([undefined, "", "0", "-1", "2.5", "2e2", ["2", "3"], "50000000"])(
    "väljer första sidan för ogiltigt sidnummer %s",
    (value) => expect(parseAdminPage(value)).toBe(1),
  );
});
