export const DEFAULT_PAGE_SIZE = 50;
export const PAGE_SIZES = [10, 25, 50, 100] as const;

export function parsePageSize(value?: string | string[] | number) {
  const size = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
  return PAGE_SIZES.includes(size as typeof PAGE_SIZES[number]) ? size : DEFAULT_PAGE_SIZE;
}

export function parsePage(value?: string | string[], pageSize = DEFAULT_PAGE_SIZE) {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 && page * parsePageSize(pageSize) <= 2_147_483_647 ? page : 1;
}
