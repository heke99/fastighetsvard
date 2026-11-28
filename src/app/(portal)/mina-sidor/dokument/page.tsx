import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { AdminPagination, parseAdminPage } from "@/components/admin/AdminPagination";
import { documentTypeLabels, listMyDocumentPage } from "@/lib/repositories/portal-document-catalog";

export const metadata = { title: "Dokument" };

export default async function DocumentsPage({ searchParams }: {
  searchParams: Promise<{ sida?: string | string[]; typ?: string; q?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user?.personId) redirect("/logga-in");
  const params = await searchParams;
  const page = parseAdminPage(params.sida);
  const type = typeof params.typ === "string" && Object.hasOwn(documentTypeLabels, params.typ) ? params.typ : "";
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 120) : "";
  const { items: documents, total } = await listMyDocumentPage(page, type, search);
  const query = { ...(type ? { typ: type } : {}), ...(search ? { q: search } : {}) };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-stone-900">Dokument</h1>
        <p className="mt-1 text-stone-600">Avtal, protokoll och andra dokument kopplade till dig.</p>
      </header>
      <form method="GET" className="card flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-0 flex-1"><label htmlFor="document-search" className="label">Sök titel eller avtalsnummer</label><input id="document-search" name="q" type="search" className="input" defaultValue={search} maxLength={120} /></div>
        <div><label htmlFor="document-type" className="label">Dokumenttyp</label><select id="document-type" name="typ" className="input" defaultValue={type}><option value="">Alla typer</option>{Object.entries(documentTypeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        <button type="submit" className="btn-primary">Visa dokument</button>
        {(type || search) && <Link href="/mina-sidor/dokument" className="btn-secondary">Rensa filter</Link>}
      </form>
      {documents.length === 0 ? (
        <div className="card space-y-2 p-8 text-stone-600"><p>{type || search ? "Inga dokument matchar ditt urval." : total ? "Inga dokument på den här sidan." : "Inga dokument att visa ännu."}</p><p>Avtal som väntar på signering finns under <Link href="/mina-sidor/avtal" className="text-brand-700 underline">Mina avtal</Link>.</p></div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {documents.map(doc => (
            <li key={doc.id} className="card flex min-w-0 flex-col gap-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h2 className="min-w-0 break-words font-semibold text-stone-900">{doc.title}</h2>
                {doc.signStatus === "signed" && <span className="badge bg-brand-100 text-brand-800">Signerat</span>}
                {doc.signStatus === "pending" && <span className="badge bg-stone-100 text-stone-700">Väntar på signering</span>}
              </div>
              <dl className="grid gap-1 text-sm text-stone-700">
                <div><dt className="inline text-stone-600">Typ: </dt><dd className="inline">{documentTypeLabels[doc.type] ?? doc.type}</dd></div>
                <div><dt className="inline text-stone-600">Avtal: </dt><dd className="inline break-all">{doc.contract?.contractNumber ?? "–"}</dd></div>
                <div><dt className="inline text-stone-600">Version: </dt><dd className="inline">{doc.version}</dd></div>
                <div><dt className="inline text-stone-600">Datum: </dt><dd className="inline">{new Date(doc.createdAt).toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" })}</dd></div>
              </dl>
              {doc.hasFile ? (
                <div className="mt-auto flex flex-wrap gap-2">
                  <a href={`/mina-sidor/dokument/${encodeURIComponent(doc.id)}/fil`} target="_blank" rel="noreferrer" aria-label={`Öppna ${doc.title} (ny flik)`} className="btn-secondary">Öppna</a>
                  <a href={`/mina-sidor/dokument/${encodeURIComponent(doc.id)}/fil?ladda-ner=1`} aria-label={`Ladda ner ${doc.title}`} className="btn-secondary">Ladda ner</a>
                </div>
              ) : <p className="mt-auto text-sm text-stone-600">Ingen fil finns tillgänglig för detta dokument. <Link href="/kontakt" className="text-brand-700 underline">Kontakta oss om du behöver en kopia</Link>.</p>}
            </li>
          ))}
        </ul>
      )}
      <AdminPagination page={page} total={total} query={query} />
    </div>
  );
}
