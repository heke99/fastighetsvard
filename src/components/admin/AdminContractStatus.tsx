import { ContractStatusBadge } from "@/components/StatusBadges";
import type { ContractStatus } from "@/lib/database-types";
import { contractEffectiveEnd } from "@/lib/contract-presentation";

type Contract = {status: ContractStatus; startDate?: string; endDate?: string | null; confirmedTerminationEndsOn?: string | null};

export function AdminContractStatus({contract, today}: {contract: Contract; today: string}) {
  if (contract.status === "ACTIVE") {
    const end = contractEffectiveEnd(contract);
    if (contract.startDate && contract.startDate.slice(0,10) > today) {
      return <span className="badge bg-blue-50 text-blue-900">Kommande</span>;
    }
    if (end && end < today) return <span className="badge bg-stone-100 text-stone-700">Perioden har passerat</span>;
  }
  return <ContractStatusBadge status={contract.status} />;
}
