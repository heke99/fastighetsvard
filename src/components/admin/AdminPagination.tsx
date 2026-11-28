import Link from "next/link";

export const ADMIN_PAGE_SIZE = 50;

export function parseAdminPage(value?: string | string[]) {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) && page > 0 && page * ADMIN_PAGE_SIZE <= 2_147_483_647 ? page : 1;
}

export function AdminPagination({ page, total, query, parameter = "sida" }: { page: number; total: number; query?: Record<string, string>; parameter?: string }) {
  if (total === 0) return null;
  const last = Math.ceil(total / ADMIN_PAGE_SIZE);

  function href(target: number) {
    const params = new URLSearchParams(query);
    params.set(parameter, String(target));
    return `?${params}`;
  }

  return (
    <nav aria-label="Sidindelning" className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <p className="text-stone-600">{page <= last ? `Sida ${page} av ${last}` : "Sidan finns inte"} · {total} totalt</p>
      <div className="flex flex-wrap gap-2">
        {page > 1 && (
          <Link href={href(page > last ? last : page - 1)} className="btn-secondary">
            {page > last ? "Sista sidan" : "Föregående"}
          </Link>
        )}
        {page < last && (
          <Link href={href(page + 1)} className="btn-secondary">Nästa</Link>
        )}
      </div>
    </nav>
  );
}
