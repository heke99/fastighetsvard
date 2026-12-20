import { MoveOutInspectionSummary } from "@/components/MoveOutInspectionSummary";
import type { MoveOutInspection } from "@/lib/move-out-inspections";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { formatSek } from "@/components/ListingCard";
import { ContractStatusBadge } from "@/components/StatusBadges";
import { calculateEarliestEndDate } from "@/lib/services/contracts";
import { SignContractForm, TerminateContractForm } from "./forms";
import { getCurrentSigningSource, getMySigningEvidence } from "@/lib/repositories/contract-signing-source";
import { getMyContract } from "@/lib/repositories/portal-records";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { contractTypeLabel, contractDateLabel, contractPeriodNotice, terminationStatusLabel } from "@/lib/contract-presentation";

export const metadata = { title: "Avtal" };

export default async function ContractDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.personId) redirect("/logga-in");
  const { id } = await params;

  const [contract, signingSource] = await Promise.all([getMyContract(id), getCurrentSigningSource(id)]);
  if (!contract) notFound();
  const signingEvidence = signingSource && !signingSource.canSign && user.organizationId
    ? await getMySigningEvidence(user.organizationId, id, signingSource.versionId) : null;

  const myParty = contract.parties.find((p) => p.personId === user.personId);
  const pendingSign =
    ["SENT_FOR_SIGNING", "PARTIALLY_SIGNED"].includes(contract.status) &&
    myParty &&
    myParty.requiredSignature !== false && !myParty.signedAt;
  const canTerminate =
    contract.isCurrentTenancy &&
    myParty &&
    ["TENANT", "CO_TENANT"].includes(myParty.role) &&
    contract.terminations.every(t=>["CANCELLED","COMPLETED"].includes(t.status));
  let earliestEnd: Date | null = null;
  if (canTerminate) {
    try { earliestEnd = calculateEarliestEndDate(contract.noticePeriodMonths); }
    catch { /* Historical invalid notice period: do not expose an unsafe termination action. */ }
  }
  const periodNotice = myParty && ["TENANT", "CO_TENANT"].includes(myParty.role) ? contractPeriodNotice(contract) : null;

  return (
    <div className="space-y-6">
      <nav aria-label="Brödsmulor" className="text-sm text-stone-500">
        <Link href="/mina-sidor/avtal" className="hover:text-brand-700">← Mina avtal</Link>
      </nav>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">Avtal {contract.contractNumber}</h1>
          <p className="mt-1 text-stone-500">
            {contract.unit.address}, {contract.unit.city} · {contract.unit.property.name}
          </p>
        </div>
        <ContractStatusBadge status={contract.status} />
      </header>

      {periodNotice && <p role="status" className="rounded-lg bg-stone-50 p-4 text-sm text-stone-700">{periodNotice}</p>}
      {contract.moveIn && (
        <section className="card space-y-3 p-5" aria-labelledby="inflyttning">
          <h2 id="inflyttning" className="font-semibold">Inflyttning</h2>
          {contract.moveIn.status === "COMPLETED" ? <p>Inflyttningen är slutförd.</p>
            : contract.moveIn.scheduledAt ? (
              <dl className="space-y-2 text-sm">
                <div><dt className="font-medium">Bekräftad tid</dt><dd>{formatViewingDateTime(contract.moveIn.scheduledAt)}</dd></div>
                <div><dt className="font-medium">Mötesplats</dt><dd>{contract.moveIn.meetingPlace}</dd></div>
                <div><dt className="font-medium">Nästa steg</dt><dd className="whitespace-pre-wrap">{contract.moveIn.nextStep}</dd></div>
              </dl>
            ) : <p>Uthyraren återkommer med en tid för inflyttningen.</p>}
        </section>
      )}
      <section aria-labelledby="villkor" className="card p-5">
        <h2 id="villkor" className="font-semibold text-stone-900">Avtalsvillkor</h2>
        <dl className="mt-3 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
          <div className="flex justify-between border-b border-stone-100 py-1.5">
            <dt className="text-stone-500">Avtalstyp</dt>
            <dd className="font-medium">{contractTypeLabel(contract.type)}</dd>
          </div>
          <div className="flex justify-between border-b border-stone-100 py-1.5">
            <dt className="text-stone-500">Hyra</dt>
            <dd className="font-medium">{formatSek(contract.rent)} kr/mån</dd>
          </div>
          <div className="flex justify-between border-b border-stone-100 py-1.5">
            <dt className="text-stone-500">Startdatum</dt>
            <dd className="font-medium">{contractDateLabel(contract.startDate)}</dd>
          </div>
          <div className="flex justify-between border-b border-stone-100 py-1.5">
            <dt className="text-stone-500">Slutdatum</dt>
            <dd className="font-medium">
              {contract.endDate ? contractDateLabel(contract.endDate) : "Tillsvidare"}
            </dd>
          </div>
          <div className="flex justify-between border-b border-stone-100 py-1.5">
            <dt className="text-stone-500">Uppsägningstid</dt>
            <dd className="font-medium">{contract.noticePeriodMonths} månader</dd>
          </div>
          {contract.deposit != null && (
            <div className="flex justify-between border-b border-stone-100 py-1.5">
              <dt className="text-stone-500">Deposition</dt>
              <dd className="font-medium">{formatSek(contract.deposit)} kr</dd>
            </div>
          )}
          {contract.invoiceReference && (
            <div className="flex justify-between border-b border-stone-100 py-1.5">
              <dt className="text-stone-500">Fakturareferens</dt>
              <dd className="font-medium">{contract.invoiceReference}</dd>
            </div>
          )}
        </dl>
      </section>

      {myParty?.requiredSignature === false && !myParty.signedAt && (
        <p className="card p-4">Din underskrift behövs inte.</p>
      )}
      {(signingSource || pendingSign) && (
        <section aria-labelledby="signera" className="card border-l-4 border-l-brand-600 p-5">
          <h2 id="signera" className="font-semibold text-stone-900">Signeringsunderlag</h2>
          {signingSource ? (
            <>
              <p className="mt-1 text-sm text-stone-600">Avtalsversion {signingSource.versionNumber}.{signingSource.canSign && " Läs igenom avtalet och bilagorna innan du skriver under."}</p>
              <ul className="mt-3 space-y-2 text-sm">
                {signingSource.assets.map((asset, index) => (
                  <li key={asset.key}>
                    <a className="inline-flex min-h-11 min-w-11 max-w-full items-center text-brand-700 underline"
                       href={`/mina-sidor/avtal/${contract.id}/signeringsunderlag/${signingSource.versionId}/${index}`}>
                      {index === 0 ? "Avtalsfil" : "Bilaga"} · {asset.name}
                    </a>
                  </li>
                ))}
              </ul>
              {pendingSign && !signingSource.canSign && (
                <p role="status" className="mt-3 text-sm text-stone-600">
                  Signering är inte tillgänglig just nu. Om tidsfristen har passerat kan du kontakta uthyraren för nästa steg.
                </p>
              )}
              {signingSource.canSign && myParty?.requiredSignature !== false && (
                <SignContractForm key={signingSource.versionId} contractId={contract.id} documentHash={signingSource.documentHash} />
              )}
            </>
          ) : <p className="mt-1 text-sm text-stone-600">Uthyraren behöver lägga till avtalsdokumentet innan du kan skriva under.</p>}
        </section>
      )}

      {myParty?.signedAt && (
        <div role="status" className="rounded-lg border border-brand-200 bg-brand-50 p-4 text-sm text-brand-900">
          <p className="font-semibold">Du har signerat avtalet.</p>
          <p className="mt-1">Din signatur registrerades {formatViewingDateTime(myParty.signedAt)}.</p>
          <p className="mt-2">
            {["SENT_FOR_SIGNING", "PARTIALLY_SIGNED"].includes(contract.status)
              ? "Signeringen väntar på övriga avtalsparter. Du behöver inte signera igen."
              : contract.status === "SIGNED"
                ? "Alla nödvändiga signaturer har registrerats. Uthyraren slutför avtalet innan det blir aktivt."
                : contract.status === "ACTIVE"
                  ? "Avtalet är aktivt. Du hittar dina avtalshandlingar under Dokument."
                  : "Din signatur är sparad. Aktuell avtalsstatus visas ovan."}
          </p>
          <a href="#parter" className="mt-2 inline-flex min-h-11 min-w-11 items-center underline">Se status för avtalsparterna</a>
        </div>
      )}

      <section aria-labelledby="parter" className="card p-5">
        <h2 id="parter" className="font-semibold text-stone-900">Avtalsparter</h2>
        <ul className="mt-3 divide-y divide-stone-100 text-sm">
          {contract.parties.map((party) => (
            <li key={party.id} className="flex items-center justify-between py-2.5">
              <span>
                <span className="font-medium text-stone-900">
                  {party.person.firstName} {party.person.lastName}
                </span>
                <span className="ml-2 text-stone-500">
                  {party.role === "LANDLORD" ? "Hyresvärd" : party.role === "TENANT" ? "Hyresgäst" : party.role === "CO_TENANT" ? "Medhyresgäst" : "Borgensman"}
                </span>
              </span>
              {party.signedAt ? (
                <span className="badge bg-brand-100 text-brand-800">
                  Signerad {formatViewingDateTime(party.signedAt)}
                </span>
              ) : (
                <span className="badge bg-stone-100 text-stone-600">{party.requiredSignature === false ? "Underskrift behövs inte" : "Ej signerad"}</span>
              )}
            </li>
          ))}
        </ul>
      </section>

      {(contract.documents.length > 0 || signingEvidence) && (
        <section aria-labelledby="dokument" className="card p-5">
          <h2 id="dokument" className="font-semibold text-stone-900">Dokument</h2>
          <ul className="mt-3 divide-y divide-stone-100 text-sm">
            {contract.documents.map((doc) => (
              <li key={doc.id} className="flex items-center justify-between py-2.5">
                {doc.signStatus === "signed" && doc.type === "CONTRACT" ? (
                  <a className="inline-flex min-h-11 min-w-11 items-center font-medium text-brand-700 underline" href={`/mina-sidor/dokument/${doc.id}/fil?ladda-ner=1`}>{doc.title}</a>
                ) : <span className="font-medium text-stone-900">{doc.title}</span>}
                <span className="text-stone-500">v{doc.version}</span>
              </li>
            ))}
          </ul>
          {signingEvidence && signingSource && <a className="mt-3 inline-flex min-h-11 items-center font-medium text-brand-700 underline"
            href={`/mina-sidor/avtal/${contract.id}/signeringsbevis/${signingSource.versionId}`}>
            Ladda ner signeringsbevis
          </a>}
        </section>
      )}

      {canTerminate && !earliestEnd && <p role="status" className="card p-4 text-sm">Uppsägningstiden kan inte verifieras. Kontakta uthyraren för att samordna slutdatum.</p>}
      {canTerminate && earliestEnd && (
        <section aria-labelledby="uppsagning" className="card border-l-4 border-l-orange-400 p-5">
          <h2 id="uppsagning" className="font-semibold text-stone-900">Säg upp avtalet</h2>
          <p className="mt-1 text-sm text-stone-600">
            Din uppsägningstid är {contract.noticePeriodMonths} månader. Tidigaste
            möjliga slutdatum är{" "}
            <strong>{earliestEnd.toLocaleDateString("sv-SE", { timeZone: "UTC" })}</strong>. Efter
            uppsägningen bokar vi förbesiktning och slutbesiktning, och du får
            information om nyckelåterlämning och slutfaktura.
          </p>
          {contract.endDate && <p className="mt-2 text-sm">Avtalets fasta slutdatum är {contractDateLabel(contract.endDate)}.</p>}
          {contract.endDate && earliestEnd.toISOString().slice(0, 10) > contractDateLabel(contract.endDate)
            ? <p role="status" className="mt-2 text-sm">Avtalet löper ut före tidigaste uppsägningsdatum. Kontakta uthyraren för manuell bedömning.</p>
            : <TerminateContractForm
            fixedEndDate={contract.endDate ? contractDateLabel(contract.endDate) : undefined}
            contractId={contract.id}
            earliestEndDate={earliestEnd.toISOString().slice(0, 10)}
            idempotencyKey={randomUUID()}
          />}
        </section>
      )}

      {contract.terminations.length > 0 && (
        <section aria-labelledby="uppsagningsinfo" className="card p-5">
          <h2 id="uppsagningsinfo" className="font-semibold text-stone-900">Uppsägning</h2>
          {contract.terminations.map((t) => (
            <dl key={t.id} className="mt-3 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
              <div className="flex justify-between border-b border-stone-100 py-1.5 sm:col-span-2"><dt className="text-stone-500">Status</dt><dd className="font-medium">{terminationStatusLabel(t.status)}</dd></div>
              <div className="flex justify-between border-b border-stone-100 py-1.5">
                <dt className="text-stone-500">Begärd</dt>
                <dd className="font-medium">{formatViewingDateTime(t.requestedAt)}</dd>
              </div>
              <div className="flex justify-between border-b border-stone-100 py-1.5">
                <dt className="text-stone-500">
                  {t.status === "CANCELLED" ? "Status":t.status === "REQUESTED" ? "Föreslaget slutdatum" : "Avtalets slutdatum"}
                </dt>
                <dd className="font-medium">
                  {t.status === "CANCELLED" ? "Uppsägningsbegäran återtagen" : t.effectiveEndDate ? contractDateLabel(t.effectiveEndDate) : "–"}
                  {t.status === "REQUESTED" && (
                    <span className="block text-xs font-normal text-stone-600">Väntar på bekräftelse</span>
                  )}
                </dd>
              </div>
              {Array.isArray(t.inspections) && t.inspections.length > 0 && (
                <div className="border-b border-stone-100 py-2 sm:col-span-2">
                  <dt className="text-stone-500">Avflyttningsbesiktningar</dt>
                  <dd className="mt-1 grid gap-3 sm:grid-cols-2">
                    {(t.inspections as MoveOutInspection[]).map(inspection => <MoveOutInspectionSummary key={inspection.type} inspection={inspection} />)}
                  </dd>
                </div>
              )}
              {t.isInternalTransfer && (
                <div className="flex justify-between border-b border-stone-100 py-1.5 sm:col-span-2">
                  <dt className="text-stone-500">Typ</dt>
                  <dd className="font-medium">Intern omflyttning {t.status !== "CANCELLED" && <span className="block text-xs font-normal text-stone-600">Kontrollera det gamla och det nya avtalets datum med uthyraren. <Link className="underline" href="/mina-sidor/avtal">Mina avtal</Link> · <Link className="underline" href="/kontakt">Kontakta uthyraren</Link></span>}</dd>
                </div>
              )}
            </dl>
          ))}
        </section>
      )}
    </div>
  );
}
