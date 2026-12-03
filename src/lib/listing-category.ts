export function listingCategoryForUnitType(type: string | undefined): "RENTAL" | "COMMERCIAL" | undefined {
  if (["APARTMENT", "STUDENT", "SHORT_TERM"].includes(type ?? "")) return "RENTAL";
  if (["COMMERCIAL", "OFFICE", "RETAIL", "WAREHOUSE"].includes(type ?? "")) return "COMMERCIAL";
}
