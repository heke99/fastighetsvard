"use client";

import { useState } from "react";
import { inheritedUnitAddress, UNIT_TYPE_LABELS, unitFormSections } from "@/lib/unit-form";

type Property = { id: string; name: string; address: string; postalCode?: string | null; city: string };
const features: Record<string, string> = { hasElevator: "Hiss", hasBalcony: "Balkong", hasPatio: "Uteplats", hasStorage: "Förråd", hasParking: "Parkering", furnished: "Möblerad", accessible: "Tillgänglighetsanpassad", petsAllowed: "Husdjur tillåtna" };

export function NewUnitFields({ properties, initialPropertyId = "" }: { properties: Property[]; initialPropertyId?: string }) {
  const initial = properties.find(property => property.id === initialPropertyId);
  const [propertyId, setPropertyId] = useState(initial?.id ?? "");
  const [type, setType] = useState("APARTMENT");
  const [values, setValues] = useState({ unitNumber: "", apartmentNumber: "", address: initial?.address ?? "", postalCode: initial?.postalCode ?? "", city: initial?.city ?? "", area: "", floorLevel: "", rooms: "", livingArea: "", rent: "", price: "", noticePeriodMonths: "3", description: "" });
  const [selectedFeatures, setSelectedFeatures] = useState<string[]>([]);
  const property = properties.find(item => item.id === propertyId);
  const sections = unitFormSections(type);
  const field = (name: keyof typeof values, label: string, options: { required?: boolean; type?: string; step?: string; min?: string; maxLength?: number; autoComplete?: string } = {}) => <div key={name}><label htmlFor={`new-unit-${name}`} className="label">{label}</label><input id={`new-unit-${name}`} name={name} {...options} value={values[name]} onChange={event => setValues(current => ({ ...current, [name]: event.target.value }))} className="input" /></div>;

  return <>
    <div className="grid gap-4 sm:grid-cols-3">
      <div><label htmlFor="new-unit-property" className="label">Fastighet</label><select id="new-unit-property" name="propertyId" required value={propertyId} onChange={event => {
        const next = properties.find(item => item.id === event.target.value);
        setValues(current => ({ ...current, ...inheritedUnitAddress(current, property, next) })); setPropertyId(event.target.value);
      }} className="input"><option value="">Välj fastighet …</option>{properties.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
      {field("unitNumber", "Objektsnummer", { required: true, maxLength: 100 })}
      <div><label htmlFor="new-unit-type" className="label">Objektstyp</label><select id="new-unit-type" name="type" required className="input" value={type} onChange={event => setType(event.target.value)}>{Object.entries(UNIT_TYPE_LABELS).filter(([value]) => ['APARTMENT','STUDENT','SHORT_TERM','COMMERCIAL','OFFICE','RETAIL','WAREHOUSE'].includes(value)).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
      {sections.residential && field("apartmentNumber", "Lägenhetsnummer (valfritt)", { maxLength: 100 })}
      {field("address", "Adress", { required: true, maxLength: 300, autoComplete: "street-address" })}
      {field("postalCode", "Postnummer (valfritt)", { maxLength: 20, autoComplete: "postal-code" })}
      {field("city", "Ort", { required: true, maxLength: 200, autoComplete: "address-level2" })}
      {field("area", "Område (valfritt)", { maxLength: 200 })}
      {property && <p className="text-sm text-stone-600 sm:col-span-3">Adressuppgifter hämtas från vald fastighet. Egna ändringar behålls om du byter fastighet. Kontrollera att adressen gäller det nya objektet.</p>}
      {sections.floor && field("floorLevel", "Våning (valfritt)", { type: "number", step: "1" })}
      {sections.rooms && field("rooms", "Antal rum (valfritt)", { type: "number", step: "0.5", min: "0" })}
      {field("livingArea", `${sections.areaLabel} (valfritt)`, { type: "number", step: "0.01", min: "0" })}
      {sections.sale ? field("price", "Försäljningspris (kr, valfritt)", { type: "number", step: "0.01", min: "0" }) : field("rent", "Hyra (kr/mån, valfritt)", { type: "number", step: "0.01", min: "0" })}
      {!sections.sale && field("noticePeriodMonths", "Uppsägningstid (månader)", { type: "number", min: "0", step: "1" })}
    </div>
    <fieldset className="space-y-2"><legend className="font-medium">Egenskaper för {UNIT_TYPE_LABELS[type].toLocaleLowerCase("sv-SE")}</legend><div className="flex flex-wrap gap-x-5 gap-y-2">{sections.features.filter(name => name !== 'hasParking').map(name => <label key={name} className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name={name} value="1" checked={selectedFeatures.includes(name)} onChange={event => setSelectedFeatures(current => event.target.checked ? [...current, name] : current.filter(item => item !== name))} className="h-5 w-5" />{features[name]}</label>)}</div></fieldset>
    <div><label htmlFor="new-unit-description" className="label">Beskrivning (valfritt)</label><textarea id="new-unit-description" name="description" rows={4} maxLength={10000} value={values.description} onChange={event => setValues(current => ({ ...current, description: event.target.value }))} className="input" /></div>
  </>;
}
