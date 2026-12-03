import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/admin/ActionForm";
import { requirePermission } from "@/lib/auth";
import { getAdminSigningDeadline, getAdminSigningSource } from "@/lib/repositories/contract-signing-source";
import { closePartialSigningAction, extendPartialSigningAction, finalizeSigningSourceAction, publishSigningSourceAction } from "./actions";
import { ContractPartySigningStatus } from "@/components/admin/ContractPartySigningStatus";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { utcTimestampForClient } from "@/lib/utc-timestamp";

export const metadata = { title: "Admin – Signeringsunderlag" };

export default async function AdminSigningSourcePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("contracts", "approve", { onUnavailable: "throw" });
  const { id } = await params;
  if (!user.organizationId) notFound();
  const source = await getAdminSigningSource(user.organizationId, id);
  if (!source) notFound();
  const { contract: data, versionId, versionNumber, assets, parties } = source;

  const deadline = data.status === "PARTIALLY_SIGNED" && versionId
    ? await getAdminSigningDeadline(user.organizationId, id, versionId)
    : null;
  const deadlineInstant = utcTimestampForClient(deadline);
  const deadlineDate = deadlineInstant ? new Date(deadlineInstant) : null;
  const deadlineExpired = deadlineDate !== null && deadlineDate.getTime() <= Date.now();

  return (
    <div className="max-w-2xl space-y-6">
      <header className="space-y-2">
        <Link href="/admin/avtal" className="inline-flex min-h-11 min-w-11 items-center text-sm text-brand-700 underline">Avtal</Link>
        <h1 className="text-2xl font-bold text-stone-900">Signeringsunderlag för {data.contractNumber}</h1>
      </header>
      <section className="card space-y-3 p-5" aria-label="Signering per avtalspart"><h2 className="font-semibold">Signering per avtalspart</h2><ContractPartySigningStatus parties={parties} landlordCountersignedAt={data.landlordCountersignedAt} /></section>
      {assets.length > 0 && (
        <section className="card space-y-3 p-5">
          <h2 className="font-semibold">Avtalsversion {versionNumber}</h2>
          <ul className="space-y-2 text-sm">
            {assets.map((asset, index) => (
              <li key={asset.key}>
                <a href={`/admin/avtal/${id}/signering/${versionId}/${index}`} className="inline-flex min-h-11 min-w-11 items-center text-brand-700 underline">
                  {index === 0 ? "Avtalsfil" : "Bilaga"} · {asset.name}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {["APPROVED", "SENT_FOR_SIGNING"].includes(data.status) ? (
        <ActionForm action={publishSigningSourceAction} submitLabel="Publicera signeringsunderlag" className="card space-y-4 p-5">
          <input type="hidden" name="contractId" value={data.id} />
          <p className="text-sm text-stone-600">Välj avtalsfilen och högst fyra bilagor. Filerna ska vara i PDF-format och får vara högst 4 MB tillsammans.</p>
          <label className="block">
            <span className="label">Avtalsfil</span>
            <input type="file" name="source" accept="application/pdf,.pdf" required className="input" />
          </label>
          <label className="block">
            <span className="label">Bilagor</span>
            <input type="file" name="attachments" accept="application/pdf,.pdf" multiple className="input" />
          </label>
        </ActionForm>
      ) : data.status === "PARTIALLY_SIGNED" ? (
        <section className="card space-y-2 p-5">
          <h2 className="font-semibold">Delvis signerat</h2>
          {deadlineDate && <p className="text-sm text-stone-600">
            Signeringsfrist: {formatViewingDateTime(deadlineDate)}
          </p>}
          {!deadlineDate && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Signeringsfristen saknas eller kan inte verifieras. Kontrollera sessionen innan du vidtar någon åtgärd.</p>}
          <p className="text-sm text-stone-600">
            {deadlineExpired
              ? "Signeringsfristen har passerat. Granska ärendet och de befintliga signaturerna innan objektet erbjuds igen."
              : "Minst en part har signerat. Avtalsfilen och befintliga signaturer bevaras medan övriga signaturer inväntas."}
          </p>
          {deadlineExpired && versionId && (
            <ActionForm action={extendPartialSigningAction} submitLabel="Förläng signeringsfristen" className="space-y-3">
              <input type="hidden" name="contractId" value={data.id} />
              <input type="hidden" name="versionId" value={versionId} />
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="confirm" value="1" required className="mt-1" />
                <span>Jag vill ge de återstående signatärerna sju dagar att signera samma avtalsversion.</span>
              </label>
            </ActionForm>
          )}
          {deadlineExpired && versionId && (
            <ActionForm action={closePartialSigningAction} submitLabel="Avsluta signeringen" className="space-y-3 border-t pt-4">
              <input type="hidden" name="contractId" value={data.id} />
              <input type="hidden" name="versionId" value={versionId} />
              <h3 className="font-semibold text-red-900">Konsekvenser av att avsluta</h3>
              <p className="text-sm text-stone-700">Avtalet avslutas och kvarvarande signeringssessioner stängs. Avtalsfiler och tidigare signaturer finns kvar för granskning. En aktiv reservation kopplad till avtalet frisläpps. Om reservationen har ett accepterat erbjudande återtas det, och den kopplade ansökan går tillbaka till granskning.</p>
              <p className="text-sm text-stone-700">Kontrollera signatärerna ovan. Avslutet kan inte användas för att ändra eller ersätta redan sparade signaturer.</p>
              <label className="block text-sm">
                Orsak till avslut
                <textarea className="input mt-1" name="reason" minLength={5} maxLength={500} required />
              </label>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="confirm" value="1" required className="mt-1" />
                <span>Jag har granskat konsekvenserna och bekräftar att avtalet och signeringen ska avslutas.</span>
              </label>
            </ActionForm>
          )}
        </section>
      ) : data.status === "RESCINDED" ? (
        <p className="card p-5">Avtalet är avslutat. Sparat signeringsunderlag finns kvar för granskning.</p>
      ) : data.status === "SIGNED" && !data.landlordCountersignedAt && (!versionId || assets.length === 0) ? (
        <p role="alert" className="card p-5 text-amber-900">Kontrasignering är spärrad tills en verifierbar avtalsversion med avtalsfil finns. Kontrollera signeringsunderlaget.</p>
      ) : data.status === "SIGNED" && !data.landlordCountersignedAt ? (
        <ActionForm action={finalizeSigningSourceAction} submitLabel="Kontrasignera avtalet" className="card space-y-4 p-5">
          <input type="hidden" name="contractId" value={data.id} />
          <input type="hidden" name="versionId" value={versionId ?? ""} />
          <p className="text-sm text-stone-600">Kontrasigneringen verifierar och låser avtalsfilen och samtliga bilagor. Hela dokumentpaketet och ett separat signeringsbevis sparas.</p>
          <label className="flex items-start gap-2">
            <input type="checkbox" name="confirm" value="1" required className="mt-1" />
            <span>Jag har granskat den signerade avtalsversionen och kontrasignerar för hyresvärden.</span>
          </label>
        </ActionForm>
      ) : <p className="card p-5">{data.landlordCountersignedAt ? "Avtalet är kontrasignerat." : "Avtalet behöver vara godkänt innan signeringsunderlaget kan publiceras."}</p>}
    </div>
  );
}
