import React from "react";

type MatchPerson = { id: string; firstName: string; lastName: string; email?: string | null };

export function ReviewMatchFields({ reviewId, entityType, invoiceId, persons }: {
  reviewId: string;
  entityType: string;
  invoiceId?: string;
  persons: MatchPerson[];
}) {
  if (entityType === "payment") {
    return (
      <p className="w-full text-sm text-stone-600">
        {invoiceId && <>Fakturareferens <strong>{invoiceId}</strong>. </>}
        Kontrollera att fakturan är importerad och att valuta och koppling stämmer innan du kör om.
      </p>
    );
  }
  if (entityType === "contract") {
    return <p className="w-full text-sm text-stone-600">Kontrollera att det externa avtalsnumret identifierar exakt ett internt avtal. En redan bunden referens skrivs inte över. Inget personval behövs.</p>;
  }
  if (entityType !== "customer" && entityType !== "invoice") return null;

  return (
    <div className="min-w-0 flex-1 basis-56">
      <label htmlFor={`person-${reviewId}`} className="label">Koppla till person</label>
      <select id={`person-${reviewId}`} name="personId" required className="input">
        <option value="">Välj person …</option>
        {persons.map(person => (
          <option key={person.id} value={person.id}>
            {person.lastName}, {person.firstName} {person.email ? `(${person.email})` : ""}
          </option>
        ))}
      </select>
    </div>
  );
}
