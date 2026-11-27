type AddressedProperty = {
  id: string;
  address: string | null;
  city: string | null;
};

function normalize(value: string | null): string {
  return (value ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("sv-SE");
}

export function groupPropertiesByAddress<T extends AddressedProperty>(properties: readonly T[]) {
  const groups = new Map<string, { key: string; properties: T[] }>();
  for (const property of properties) {
    const address = normalize(property.address);
    const city = normalize(property.city);
    const key = JSON.stringify(address && city ? [city, address] : [property.id]);
    const existing = groups.get(key);
    if (existing) {
      existing.properties.push(property);
    } else {
      groups.set(key, { key, properties: [property] });
    }
  }
  return [...groups.values()];
}
