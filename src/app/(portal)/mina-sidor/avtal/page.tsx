import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { formatSek } from "@/components/ListingCard";
import { ContractStatusBadge } from "@/components/StatusBadges";
import { contractDateLabel, contractPeriodNotice } from "@/lib/contract-presentation";
import { getCurrentSigningSource } from "@/lib/repositories/contract-signing-source";
import { listMyContracts } from "@/lib/repositories/portal-records";

export const metadata = { title: "Mina avtal" };

export default async function MyContractsPage() {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.personId) redirect("/logga-in");

  const contracts = await listMyContracts();
  const signingStatuses = new Set(["SENT_FOR_SIGNING", "PARTIALLY_SIGNED", "SIGNED", "ACTIVE", "RESCINDED", "TERMINATED", "ENDED", "ARCHIVED"]);
  const signingSources = new Map(await Promise.all(
    contracts.filter((contract) => signingStatuses.has(contract.status))
      .map(async (contract) => [contract.id, await getCurrentSigningSource(contract.id)] as const),
  ));

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-stone-900">Mina avtal</h1>
        <p className="mt-1 text-stone-500">Här finns dina nuvarande och tidigare hyresavtal, samt avtal som väntar på din eller en annan parts underskrift.</p>
      </header>

      {contracts.length === 0 ? (
        <div className="card p-10 text-center text-stone-500">Du har inga avtal ännu.</div>
      ) : (
        <ul className="space-y-3">
          {contracts.map((contract) => {
            const source = signingSources.get(contract.id);
            const pendingMySignature = ["SENT_FOR_SIGNING","PARTIALLY_SIGNED"].includes(contract.status) &&
              contract.parties?.some((party: { personId: string; signedAt?: string | null; requiredSignature?: boolean }) => party.personId === user.personId && !party.signedAt && party.requiredSignature !== false);
            const optionalSignature = contract.parties?.some((party: { personId: string; signedAt?: string | null; requiredSignature?: boolean }) =>
              party.personId === user.personId && !party.signedAt && party.requiredSignature === false);
            const needsMySignature = !optionalSignature && source?.canSign === true;
            return (
              <li key={contract.id} className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-semibold text-stone-900">
                    {contract.contractNumber} · {contract.unit.address}
                  </p>
                  <p className="text-sm text-stone-500">
                    {formatSek(contract.rent)} kr/mån · fr.o.m.{" "}
                    {contractDateLabel(contract.startDate)}
                  </p>
                  {contract.parties?.some((party: { personId: string; role?: string }) => party.personId === user.personId && ["TENANT", "CO_TENANT"].includes(party.role ?? "")) && contractPeriodNotice(contract) && <p className="mt-1 text-sm text-stone-600">{contractPeriodNotice(contract)}</p>}
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-3">
                  <ContractStatusBadge status={contract.status} />
                  <Link href={`/mina-sidor/avtal/${contract.id}${needsMySignature ? "#signera" : ""}`} className={needsMySignature ? "btn-primary" : "btn-secondary"}>
                    {needsMySignature ? "Signera" : "Visa"}
                  </Link>
                  {optionalSignature && <p className="basis-full text-sm text-stone-600">Din underskrift behövs inte.</p>}
                  {pendingMySignature && !needsMySignature && <p className="basis-full text-sm text-stone-600">{source ? "Signering är inte tillgänglig. Kontakta uthyraren för nästa steg." : "Vi väntar på att uthyraren ska lägga till avtalsdokumentet."}</p>}
                  {!needsMySignature && source && (
                    <Link href={`/mina-sidor/avtal/${contract.id}#signera`} className="inline-flex min-h-11 min-w-11 items-center text-sm text-brand-700 underline">
                      Signeringsunderlag
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
