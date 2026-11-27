import Link from "next/link";
import { redirect } from "next/navigation";
import { ADMIN_PAGE_SIZE, AdminPagination, parseAdminPage } from "@/components/admin/AdminPagination";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata = { title: "Admin – Gallringsöversyn" };

type ReviewItem = {
  id: string;
  type: string;
  retentionUntil: string;
  archived: boolean;
};

const dateFormat = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeZone: "Europe/Stockholm" });

export default async function RetentionReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ sida?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user?.organizationId || !user.roleSlugs.includes("superadmin") ||
      !hasPermission(user.permissions, "persons", "read")) redirect("/admin");

  const page = parseAdminPage((await searchParams).sida);
  const { data, error } = await createAdminClient().rpc("list_document_retention_review", {
    p_organization_id: user.organizationId,
    p_actor_user_id: user.id,
    p_offset: (page - 1) * ADMIN_PAGE_SIZE,
    p_limit: ADMIN_PAGE_SIZE,
  });
  if (error?.message === "permission_denied") redirect("/admin");
  if (error) throw new Error("Gallringsöversynen kunde inte läsas.");
  const { items, total } = data as { items: ReviewItem[]; total: number };

  return (
    <section className="space-y-4">
      <Link href="/admin/hyresgaster" className="text-sm font-medium text-brand-800 underline">Hyresgäster &amp; personer</Link>
      <header>
        <h1 className="text-2xl font-bold text-stone-900">Gallringsöversyn</h1>
        <p className="mt-1 text-sm text-stone-600">
          Dokument vars registrerade bevarandedatum har passerat. Bedöm fortsatt behov och bevarandekrav innan en åtgärd beslutas.
        </p>
      </header>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[36rem] text-left text-sm">
          <thead className="border-b border-stone-200 bg-stone-50">
            <tr>
              <th scope="col" className="px-4 py-3">Dokument-ID</th>
              <th scope="col" className="px-4 py-3">Dokumenttyp</th>
              <th scope="col" className="px-4 py-3">Bevarandedatum</th>
              <th scope="col" className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-200">
            {items.map((item) => (
              <tr key={item.id}>
                <td className="px-4 py-3 font-mono text-xs">{item.id}</td>
                <td className="px-4 py-3">{item.type}</td>
                <td className="px-4 py-3">{dateFormat.format(new Date(`${item.retentionUntil}Z`))}</td>
                <td className="px-4 py-3">{item.archived ? "Arkiverat" : "Aktivt"}</td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-stone-600">
                  {total ? "Inga dokument på den här sidan." : "Inga dokument med passerat bevarandedatum hittades."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <AdminPagination page={page} total={total} />
    </section>
  );
}
