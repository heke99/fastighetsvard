import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { listMyDocuments } from "@/lib/repositories/portal-records";

export const metadata = { title: "Dokument" };

const typeLabels: Record<string, string> = {
  CONTRACT: "Hyresavtal",
  TERMINATION: "Uppsägning",
  INSPECTION_PROTOCOL: "Besiktningsprotokoll",
  KEY_RECEIPT: "Nyckelkvittens",
  INFO_LETTER: "Informationsbrev",
  INVOICE: "Faktura",
  CREDIT_NOTE: "Kreditfaktura",
  PAYMENT_PLAN: "Betalningsplan",
  POWER_OF_ATTORNEY: "Fullmakt",
  SUBLEASE: "Andrahandsuthyrning",
  TRANSFER: "Överlåtelse",
  GUARANTEE: "Borgensförbindelse",
  SALE_DOCUMENT: "Försäljningsdokument",
  ENERGY_DECLARATION: "Energideklaration",
  FLOORPLAN: "Ritning",
  OTHER: "Övrigt",
};

export default async function DocumentsPage() {
  const user = await getCurrentUser();
  if (!user?.personId) redirect("/logga-in");

  const documents = await listMyDocuments();

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-stone-900">Dokument</h1>
        <p className="mt-1 text-stone-500">Avtal, protokoll och andra dokument kopplade till dig.</p>
      </header>

      {documents.length === 0 ? (
        <div className="card p-10 text-center text-stone-500">Inga dokument att visa.</div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {documents.map((doc) => (
            <li key={doc.id} className="card flex min-w-0 flex-col gap-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h2 className="min-w-0 break-words font-semibold text-stone-900">{doc.title}</h2>
                {doc.signStatus === "signed" && <span className="badge bg-brand-100 text-brand-800">Signerat</span>}
                {doc.signStatus === "pending" && <span className="badge bg-stone-100 text-stone-700">Väntar på signering</span>}
              </div>
              <dl className="grid gap-1 text-sm text-stone-700">
                <div><dt className="inline text-stone-500">Typ: </dt><dd className="inline">{typeLabels[doc.type] ?? doc.type}</dd></div>
                <div><dt className="inline text-stone-500">Avtal: </dt><dd className="inline break-all">{doc.contract?.contractNumber ?? "–"}</dd></div>
                <div><dt className="inline text-stone-500">Version: </dt><dd className="inline">{doc.version}</dd></div>
                <div><dt className="inline text-stone-500">Datum: </dt><dd className="inline">{new Date(doc.createdAt).toLocaleDateString("sv-SE")}</dd></div>
              </dl>
              {doc.hasFile ? (
                <div className="mt-auto flex flex-wrap gap-2">
                  <a href={`/mina-sidor/dokument/${doc.id}/fil`} target="_blank" rel="noreferrer" aria-label={`Öppna ${doc.title} (ny flik)`} className="btn-secondary">Öppna</a>
                  <a href={`/mina-sidor/dokument/${doc.id}/fil?ladda-ner=1`} aria-label={`Ladda ner ${doc.title}`} className="btn-secondary">Ladda ner</a>
                </div>
              ) : <p className="mt-auto text-sm text-stone-600">Ingen fil finns tillgänglig för detta dokument.</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
