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

  const pages = [...new Set([1, page - 1, page, page + 1, last])].filter(n => n >= 1 && n <= last).sort((a,b) => a-b);

  return (
    <nav aria-label="Sidindelning" className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <p className="text-stone-600">{page <= last ? `Sida ${page} av ${last}` : "Sidan finns inte"} · {total} totalt</p>
      <div className="flex flex-wrap gap-2">
        {page > 1 && (
          <Link href={href(page > last ? last : page - 1)} className="btn-secondary">
            {page > last ? "Sista sidan" : "Föregående"}
          </Link>
        )}
        {pages.map(n => <Link key={n} href={href(n)} aria-label={`Sida ${n}`} aria-current={n === page ? "page" : undefined} className={n === page ? "btn-primary min-w-11 px-2" : "btn-secondary min-w-11 px-2"}>{n}</Link>)}
        {page < last && (
          <Link href={href(page + 1)} className="btn-secondary">Nästa</Link>
        )}
      </div>
    </nav>
  );
}
