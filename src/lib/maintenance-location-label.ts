export interface MaintenanceUnitLabel {
  unitNumber: string;
  address: string;
  city: string;
}

export function maintenanceUnitLabel(unit: MaintenanceUnitLabel): string {
  return [unit.unitNumber && `Objekt ${unit.unitNumber}`, unit.address, unit.city].filter(Boolean).join(" · ");
}
