import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { contactImportAllowed } from "@/lib/import-switches";
import { listAdminImportJobs } from "@/lib/repositories/admin-records";
import { AdminPagination, parseAdminPage, parseAdminPageSize } from "@/components/admin/AdminPagination";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { ContactForm } from "./ContactForm";

export const metadata = { title: "Kontaktimport" };

export default async function Contacts({searchParams}:{searchParams:Promise<{sida?:string;sidstorlek?:string}>}) {
  const user = await getCurrentUser({onUnavailable:"throw"});
  if (!user?.organizationId || user.supplierId || !contactImportAllowed(user.permissions)) redirect("/admin");
  const params = await searchParams;
  const size = parseAdminPageSize(params.sidstorlek);
  const page = parseAdminPage(params.sida,size);
  const {items,total} = await listAdminImportJobs(user.organizationId,"contacts","COMPLETED",(page-1)*size,size);
  if (page>Math.max(1,Math.ceil(total/size))) redirect("/admin/hyresgaster/import/kontakter");
  return <div className="max-w-3xl space-y-5">
    <h1 className="text-2xl font-bold">Kontaktimport</h1>
    <ContactForm/>
    <h2 className="text-lg font-semibold">Sparade kontaktgrupper</h2>
    {!total && <p>Inga kontakter har importerats ännu.</p>}
    <ol className="space-y-3">{items.map(job=><li key={String(job.id)} className="card p-4 [overflow-wrap:anywhere]">
      <p>{formatViewingDateTime(String(job.createdAt))} · {String(job.totalRows)} kontakter</p>
      <p>{String(job.successRows)} nya och {String(job.skippedRows)} befintliga</p>
      <p className="text-sm">Importgrupp {String(job.id)}</p>
    </li>)}</ol>
    <AdminPagination page={page} total={total} pageSize={size}/>
  </div>;
}
