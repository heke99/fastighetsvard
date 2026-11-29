import { formatViewingDateTime } from "@/lib/viewing-time";

export type SigningParty = {
  id: string; role: string; signedAt: string | null; requiredSignature?: boolean;
  person?: { firstName: string; lastName: string } | null;
};

export function ContractPartySigningStatus({ parties, landlordCountersignedAt }: { parties: SigningParty[]; landlordCountersignedAt?: string | null }) {
  const signers = parties.filter(party => party.role !== "LANDLORD");
  return <div className="min-w-0 space-y-3 text-sm [overflow-wrap:anywhere]">
    {signers.length ? <ul className="space-y-3">{signers.map(party => <li key={party.id}><p className="font-medium">{party.person ? `${party.person.firstName} ${party.person.lastName}` : "Personuppgift saknas"} <span className="font-normal text-stone-600">· {({ TENANT: "Hyresgäst", CO_TENANT: "Medhyresgäst", GUARANTOR: "Borgensman" })[party.role] ?? "Avtalspart"}</span></p><p className={party.signedAt ? "text-brand-800" : "text-stone-600"}>{party.signedAt ? `Signerade ${formatViewingDateTime(party.signedAt)}` : party.requiredSignature === false ? "Signatur krävs inte" : "Väntar på signatur"}</p></li>)}</ul> : <p>Inga signatärer är registrerade.</p>}
    <p className="border-t border-stone-200 pt-2"><strong>Hyresvärden:</strong> {landlordCountersignedAt ? `Kontrasignerade ${formatViewingDateTime(landlordCountersignedAt)}` : "Inte kontrasignerat"}</p>
  </div>;
}
