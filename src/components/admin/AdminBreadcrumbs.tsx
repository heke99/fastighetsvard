"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { adminBreadcrumbEntries } from "@/lib/admin-breadcrumbs";
export function AdminBreadcrumbs({ permissions }: { permissions: string[] }) {
  const pathname = usePathname(); const query = useSearchParams();
  const entries = adminBreadcrumbEntries(pathname, query.toString(), permissions);
  if (entries.length === 0) return null;
  return <nav aria-label="Sidans plats" className="mb-4 text-sm"><ol className="flex flex-wrap items-center gap-x-2 gap-y-1">{entries.map((entry,index) => <li key={`${entry.href}-${index}`} className="flex min-w-0 items-center gap-2">{index>0 && <span aria-hidden="true" className="text-stone-500">/</span>}{index===entries.length-1 ? <span aria-current="page" className="break-words font-medium text-stone-700">{entry.label}</span> : <Link href={entry.href} className="inline-flex min-h-11 min-w-11 items-center text-brand-800 underline">{entry.label}</Link>}</li>)}</ol></nav>;
}
