export interface MaintenanceUnitLabel {
  unitNumber: string;
  address: string;
  city: string;
  type?: string | null;
}

const types: Record<string,string> = {
  APARTMENT:"Bostad", STUDENT:"Studentbostad", SHORT_TERM:"Korttidsboende",
  COMMERCIAL:"Lokal", OFFICE:"Kontor", RETAIL:"Butik", WAREHOUSE:"Lager",
  PARKING:"Parkering", GARAGE:"Garage", STORAGE:"Förråd", APARTMENT_SALE:"Bostad",
  LAND:"Mark", PROPERTY_SALE:"Fastighet",
};
export function maintenanceUnitLabel(unit: MaintenanceUnitLabel): string {
  return [unit.type && Object.hasOwn(types,unit.type) ? types[unit.type] : null, unit.unitNumber && `Objekt ${unit.unitNumber}`, unit.address, unit.city].filter(Boolean).join(" · ");
}

export function maintenancePropertyLabel(property: {name?: string|null; address?: string|null; city?: string|null}): string {
  return [...new Set([property.name,property.address,property.city].filter(Boolean))].join(" · ");
}

/** Missing historical relations are not the same thing as a common area. */
export function maintenanceRequestLocationLabel(request: {
  unitId?: string|null; propertyId?: string|null;
  unit?: {address?: string|null;city?: string|null}|null;
  property?: {address?: string|null;city?: string|null}|null;
}): string {
  if (request.unit) return [request.unit.address,request.unit.city].filter(Boolean).join(", ") || "Objektets adress saknas";
  if (request.unitId) return "Tidigare objekt – adress saknas";
  if (request.property?.address) return `${[request.property.address,request.property.city].filter(Boolean).join(", ")} · allmänt utrymme`;
  if (request.propertyId) return "Allmänt utrymme – fastighetens adress saknas";
  return "Plats saknas";
}
