/** Mirror the positive amount and precision constraints of the listing commands. */
export function hasPublishableAmount(override: string, fallback: string | number | null | undefined, category: string): boolean {
  const value = override.trim() ? override : fallback;
  if (value == null) return false;
  const normalized = String(value).trim().replace(",", ".");
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return false;
  const amount = Number(normalized);
  return Number.isFinite(amount) && amount > 0 && amount <= (category === "SALE" ? 999_999_999_999.99 : 9_999_999_999.99);
}
