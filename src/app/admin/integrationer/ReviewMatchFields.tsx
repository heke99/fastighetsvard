"use client";
import React, { useState } from "react";

type MatchPerson = { id: string; firstName: string; lastName: string; email?: string | null };

export function ReviewMatchFields({ reviewId, entityType, invoiceId, persons }: {
  reviewId: string;
  entityType: string;
  invoiceId?: string;
  persons: MatchPerson[];
}) {
  const [selectedId, setSelectedId] = useState("");
  const selected = persons.find(person => person.id === selectedId);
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
      <select id={`person-${reviewId}`} name="personId" required className="input" value={selected?.id ?? ""} onChange={event => setSelectedId(event.target.value)}>
        <option value="">Välj person …</option>
        {persons.map(person => (
          <option key={person.id} value={person.id}>
            Kund-ID {person.id} · {person.lastName}, {person.firstName} {person.email ? `(${person.email})` : ""}
          </option>
        ))}
      </select>
      <label key={selected?.id ?? ""} className="mt-2 flex min-h-11 items-center gap-2 break-all text-sm">
        <input type="checkbox" required name="confirmedPersonId" value={selected?.id ?? ""} disabled={!selected} />
        {selected ? `Jag bekräftar kopplingen till ${selected.firstName} ${selected.lastName} · Kund-ID ${selected.id}` : "Välj en person och bekräfta kopplingen."}
      </label>
    </div>
  );
}
