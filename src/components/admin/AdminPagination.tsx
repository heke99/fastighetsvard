import Link from "next/link";
import { DEFAULT_PAGE_SIZE, PAGE_SIZES, parsePage, parsePageSize } from "@/lib/pagination";

export const ADMIN_PAGE_SIZE = DEFAULT_PAGE_SIZE;
export const parseAdminPageSize = parsePageSize;
export const parseAdminPage = parsePage;

export function AdminPagination({ page, total, query, parameter = "sida", documentNavigation = false, pageSize }: { page: number; total: number; query?: Record<string, string>; parameter?: string; documentNavigation?: boolean; pageSize?: number }) {
  if (total === 0) return null;
  const size = parsePageSize(pageSize);
  const last = Math.ceil(total / size);

  function href(target: number) {
    const params = new URLSearchParams(query);
    params.set(parameter, String(target));
    if (pageSize !== undefined) params.set("sidstorlek", String(size));
    return `?${params}`;
  }

  function sizeHref(nextSize: number) {
    const params = new URLSearchParams(query);
    for (const key of ["sida", "connections", "jobs", "reviews", "persons", "subscriptions", "deliveries", "inbound", "meddelanden", "meddelandesida", "anteckningssida", "historiksida", parameter]) params.delete(key);
    params.set("sidstorlek", String(nextSize));
    return `?${params}`;
  }

  const pages = [...new Set([1, page - 1, page, page + 1, last])].filter(n => n >= 1 && n <= last).sort((a,b) => a-b);
  const PageLink = documentNavigation ? "a" : Link;

  return (
    <nav aria-label="Sidindelning" className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <div className="space-y-2">
        <p className="text-stone-600">{page <= last ? `Visar ${(page - 1) * size + 1}–${Math.min(page * size, total)} av ${total} · Sida ${page} av ${last}` : `Sidan finns inte · ${total} totalt`}</p>
        {pageSize !== undefined && <div role="group" className="flex flex-wrap items-center gap-1" aria-label="Antal rader per sida"><span className="mr-1">Rader per sida:</span>{PAGE_SIZES.map(value => <PageLink key={value} href={sizeHref(value)} aria-current={value === size ? "true" : undefined} className={`${value === size ? "btn-primary" : "btn-secondary"} min-w-11 px-2`}>{value}</PageLink>)}</div>}
      </div>
      <div className="flex flex-wrap gap-2">
        {page > 1 && (
          <PageLink href={href(page > last ? last : page - 1)} className="btn-secondary">
            {page > last ? "Sista sidan" : "Föregående"}
          </PageLink>
        )}
        {pages.map(n => <PageLink key={n} href={href(n)} aria-label={`Sida ${n}`} aria-current={n === page ? "page" : undefined} className={n === page ? "btn-primary min-w-11 px-2" : "btn-secondary min-w-11 px-2"}>{n}</PageLink>)}
        {page < last && (
          <PageLink href={href(page + 1)} className="btn-secondary">Nästa</PageLink>
        )}
      </div>
    </nav>
  );
}
