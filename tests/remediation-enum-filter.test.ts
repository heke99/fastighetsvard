import { describe, expect, it } from "vitest";
import { enumFilter, UnitStatusValues, ListingCategoryValues } from "@/lib/api/enum-filters";
describe("FAD-222 enum filters", () => {
  it("normalizes valid filter values", () => {
    expect(enumFilter(" rented ", UnitStatusValues, "status")).toBe("RENTED");
    expect(enumFilter(null, ListingCategoryValues, "category")).toBeNull();
  });
  it.each(["bogus","", "rented,blocked"])("rejects invalid %s as client error", value => {
    try { enumFilter(value, UnitStatusValues, "status"); throw new Error("unexpected success"); }
    catch (error) { expect(error).toMatchObject({status:400, code:"invalid_filter"}); }
  });
});
