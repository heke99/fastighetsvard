import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { formatSek } from "@/components/ListingCard";
import { ContractStatusBadge } from "@/components/StatusBadges";
import { getCurrentSigningSource } from "@/lib/repositories/contract-signing-source";
import { listMyContracts } from "@/lib/repositories/portal-records";

export const metadata = { title: "Mina avtal" };

export default async function MyContractsPage() {
  const user = await getCurrentUser();
  if (!user?.personId) redirect("/logga-in");

  const contracts = await listMyContracts();
  const eligible = new Set((await Promise.all(contracts.filter(c=>["SENT_FOR_SIGNING","PARTIALLY_SIGNED"].includes(c.status)).map(async c=> (await getCurrentSigningSource(c.id))?.canSign?c.id:null))).filter(Boolean));

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-stone-900">Mina avtal</h1>
        <p className="mt-1 text-stone-500">Alla dina hyresavtal – aktiva, historiska och sådana som väntar på signering.</p>
      </header>

      {contracts.length === 0 ? (
        <div className="card p-10 text-center text-stone-500">Du har inga avtal ännu.</div>
      ) : (
        <ul className="space-y-3">
          {contracts.map((contract) => {
            const needsMySignature =
              eligible.has(contract.id);
            return (
              <li key={contract.id} className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-semibold text-stone-900">
                    {contract.contractNumber} · {contract.unit.address}
                  </p>
                  <p className="text-sm text-stone-500">
                    {formatSek(contract.rent)} kr/mån · fr.o.m.{" "}
                    {new Date(contract.startDate).toLocaleDateString("sv-SE")}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <ContractStatusBadge status={contract.status} />
                  <Link href={`/mina-sidor/avtal/${contract.id}`} className={needsMySignature ? "btn-primary" : "btn-secondary"}>
                    {needsMySignature ? "Signera" : "Visa"}
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
