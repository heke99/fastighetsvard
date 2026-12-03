import Link from "next/link";
import { redirect } from "next/navigation";
import { AdminPagination, parseAdminPage, parseAdminPageSize } from "@/components/admin/AdminPagination";
import { ActionForm } from "@/components/admin/ActionForm";
import { purgeMaintenanceDocument, purgeRetiredWebhookPayloads } from "./actions";
import { getCurrentUser } from "@/lib/auth";
import { utcTimestampForClient } from "@/lib/utc-timestamp";
import { hasPermission } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata = { title: "Admin – Gallringsöversyn" };

type ReviewItem = {
  id: string;
  type: string;
  retentionUntil: string | null;
  createdAt: string;
  sizeBytes: number;
  mimeType: string;
  requestStatus: string | null;
  archived: boolean;
  canPurge: boolean | null;
  purgePending: boolean;
};

const dateFormat = new Intl.DateTimeFormat("sv-SE", { dateStyle: "medium", timeZone: "Europe/Stockholm" });
function reviewDate(value: string | null) {
  const instant = utcTimestampForClient(value);
  return instant ? dateFormat.format(new Date(instant)) : value ? "Ogiltigt datum – kontrollera underlaget" : "Ej bedömt";
}

export default async function RetentionReviewPage({
  searchParams,
}: {
  searchParams: Promise<{ sida?: string | string[]; sidstorlek?: string | string[] }>;
}) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId || !user.roleSlugs.includes("superadmin") ||
      !hasPermission(user.permissions, "persons", "read")) redirect("/admin");

  const pageSize = parseAdminPageSize((await searchParams).sidstorlek);
  const page = parseAdminPage((await searchParams).sida, pageSize);
  const { data, error } = await createAdminClient().rpc("list_document_retention_review", {
    p_organization_id: user.organizationId,
    p_actor_user_id: user.id,
    p_offset: (page - 1) * pageSize,
    p_limit: pageSize,
  });
  if (error?.message === "permission_denied") redirect("/admin");
  if (error) throw new Error("Gallringsöversynen kunde inte läsas.");
  const { items, total } = data as { items: ReviewItem[]; total: number };

  return (
    <section className="space-y-4">
      <Link href="/admin/hyresgaster" className="inline-flex min-h-11 min-w-11 items-center text-sm font-medium text-brand-800 underline">Hyresgäster &amp; personer</Link>
      <header>
        <h1 className="text-2xl font-bold text-stone-900">Gallringsöversyn</h1>
        <p className="mt-1 text-sm text-stone-600">
          Dokument med passerat bevarandedatum och felanmälningsbilagor utan beslutad bevarandetid. Ej bedömda bilagor kan inte gallras här. Bedöm fortsatt behov innan ett beslut tas.
        </p>
      </header>
      <div className="card overflow-x-auto">
        <table className="admin-responsive-table w-full min-w-[36rem] text-left text-sm">
          <thead className="border-b border-stone-200 bg-stone-50">
            <tr>
              <th scope="col" className="px-4 py-3">Dokument-ID</th>
              <th scope="col" className="px-4 py-3">Dokumenttyp</th>
              <th scope="col" className="px-4 py-3">Bevarandedatum</th>
              <th scope="col" className="px-4 py-3">Status</th>
              <th scope="col" className="px-4 py-3">Åtgärd</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-200">
            {items.map((item) => (
              <tr key={item.id}>
                <td data-label="Dokumentreferens" className="px-4 py-3 font-mono text-xs">{item.id}</td>
                <td data-label="Dokumenttyp" className="px-4 py-3">{item.type}<span className="block text-xs text-stone-600">{item.mimeType} · {Math.ceil(item.sizeBytes/1024)} KB · {item.requestStatus ?? "Inget ärende"}</span></td>
                <td data-label="Bevarandedatum" className="px-4 py-3">{reviewDate(item.retentionUntil)}<span className="block text-xs text-stone-600">Skapat: {reviewDate(item.createdAt)}</span></td>
                <td data-label="Status" className="px-4 py-3">{item.purgePending ? "Gallring påbörjad" : item.archived ? "Arkiverat" : "Aktivt"}</td>
                <td data-label="Åtgärd" className="px-4 py-3">
                  {item.canPurge ? (
                    <ActionForm action={purgeMaintenanceDocument} submitLabel={item.purgePending ? "Slutför gallring" : "Gallra bilagan"}>
                      <input type="hidden" name="id" value={item.id} />
                      <label className="flex min-h-11 items-center gap-2 text-sm">
                        <input type="checkbox" name="confirm" value="1" required />
                        Jag har bedömt att filen och dokumentposten får tas bort permanent.
                      </label>
                    </ActionForm>
                  ) : "Manuell översyn"}
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-stone-600">
                  {total ? "Inga dokument på den här sidan." : "Inga dokument för gallringsöversyn hittades."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <AdminPagination pageSize={pageSize} page={page} total={total} />
      <ActionForm action={purgeRetiredWebhookPayloads} submitLabel="Gallra webhookinnehåll" className="card space-y-3 p-5">
        <h2 className="font-semibold">Webhookinnehåll</h2>
        <p className="text-sm text-stone-600">Gallra innehåll och feltexter i slutbehandlade leveranser från avslutade prenumerationer. Leveransstatus och tidsstämplar finns kvar.</p>
        <label className="block text-sm">
          Gallra leveranser före datumet (UTC)
          <input className="input mt-1" name="before" type="date" required />
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" name="confirm" value="1" required />
          Jag har bedömt att innehållet får tas bort permanent.
        </label>
      </ActionForm>
    </section>
  );
}
