export const UNIT_TYPE_LABELS: Record<string, string> = {
  APARTMENT: "Hyreslägenhet", APARTMENT_SALE: "Bostad till salu", COMMERCIAL: "Lokal", OFFICE: "Kontor", RETAIL: "Butik",
  WAREHOUSE: "Lager", GARAGE: "Garage", PARKING: "Parkeringsplats", STORAGE: "Förråd", STUDENT: "Studentbostad",
  SHORT_TERM: "Korttidsboende", LAND: "Mark", PROPERTY_SALE: "Fastighet till salu",
};

export function unitFormSections(type: string) {
  const residential = ["APARTMENT", "APARTMENT_SALE", "STUDENT", "SHORT_TERM"].includes(type);
  const sale = ["APARTMENT_SALE", "PROPERTY_SALE"].includes(type);
  const commercial = ["COMMERCIAL", "OFFICE", "RETAIL", "WAREHOUSE"].includes(type);
  return { residential, sale, floor: residential || commercial || type === "STORAGE", rooms: residential,
    areaLabel: residential ? "Boyta (m²)" : type === "LAND" ? "Markyta (m²)" : "Yta (m²)",
    features: residential ? ["hasElevator", "hasBalcony", "hasPatio", "hasStorage", "hasParking", "furnished", "accessible", "petsAllowed"]
      : commercial ? ["hasElevator", "hasStorage", "hasParking", "accessible"] : ["accessible"],
  };
}

export function inheritedUnitAddress(current: { address: string; postalCode: string; city: string }, previous: { address: string; postalCode?: string | null; city: string } | undefined, next: { address: string; postalCode?: string | null; city: string } | undefined) {
  return {
    address: !current.address || current.address === previous?.address ? next?.address ?? "" : current.address,
    postalCode: !current.postalCode || current.postalCode === previous?.postalCode ? next?.postalCode ?? "" : current.postalCode,
    city: !current.city || current.city === previous?.city ? next?.city ?? "" : current.city,
  };
}
