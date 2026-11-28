import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/admin/ActionForm";
import { requirePermission } from "@/lib/auth";
import { getAdminSigningDeadline, getAdminSigningSource } from "@/lib/repositories/contract-signing-source";
import { closePartialSigningAction, extendPartialSigningAction, finalizeSigningSourceAction, publishSigningSourceAction } from "./actions";

export const metadata = { title: "Admin – Signeringsunderlag" };

export default async function AdminSigningSourcePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("contracts", "approve");
  const { id } = await params;
  if (!user.organizationId) notFound();
  const source = await getAdminSigningSource(user.organizationId, id);
  if (!source) notFound();
  const { contract: data, versionId, versionNumber, assets } = source;

  const deadline = data.status === "PARTIALLY_SIGNED" && versionId
    ? await getAdminSigningDeadline(user.organizationId, id, versionId)
    : null;
  const deadlineDate = deadline ? new Date(`${deadline}Z`) : null;
  const deadlineExpired = deadlineDate !== null && deadlineDate.getTime() <= Date.now();

  return (
    <div className="max-w-2xl space-y-6">
      <header className="space-y-2">
        <Link href="/admin/avtal" className="text-sm text-brand-700 underline">Avtal</Link>
        <h1 className="text-2xl font-bold text-stone-900">Signeringsunderlag för {data.contractNumber}</h1>
      </header>
      {assets.length > 0 && (
        <section className="card space-y-3 p-5">
          <h2 className="font-semibold">Avtalsversion {versionNumber}</h2>
          <ul className="space-y-2 text-sm">
            {assets.map((asset, index) => (
              <li key={asset.key}>
                <a href={`/admin/avtal/${id}/signering/${versionId}/${index}`} className="text-brand-700 underline">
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
            Signeringsfrist: {deadlineDate.toLocaleString("sv-SE", { timeZone: "Europe/Stockholm" })}
          </p>}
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
              <label className="block text-sm">
                Orsak till avslut
                <textarea className="input mt-1" name="reason" minLength={5} maxLength={500} required />
              </label>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="confirm" value="1" required className="mt-1" />
                <span>Jag bekräftar att signeringen ska stängas och att en eventuell aktiv reservation ska frisläppas.</span>
              </label>
            </ActionForm>
          )}
        </section>
      ) : data.status === "RESCINDED" ? (
        <p className="card p-5">Avtalet är avslutat. Sparat signeringsunderlag finns kvar för granskning.</p>
      ) : data.status === "SIGNED" && !data.landlordCountersignedAt ? (
        <ActionForm action={finalizeSigningSourceAction} submitLabel="Kontrasignera avtalet" className="card space-y-4 p-5">
          <input type="hidden" name="contractId" value={data.id} />
          <input type="hidden" name="versionId" value={versionId ?? ""} />
          <p className="text-sm text-stone-600">Kontrasigneringen verifierar samtliga avtalsfiler och sparar huvudavtalet med ett separat signeringsbevis.</p>
          <label className="flex items-start gap-2">
            <input type="checkbox" name="confirm" value="1" required className="mt-1" />
            <span>Jag har granskat den signerade avtalsversionen och kontrasignerar för hyresvärden.</span>
          </label>
        </ActionForm>
      ) : <p className="card p-5">{data.landlordCountersignedAt ? "Avtalet är kontrasignerat." : "Avtalet behöver vara godkänt innan signeringsunderlaget kan publiceras."}</p>}
    </div>
  );
}
