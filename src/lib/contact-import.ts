import { z } from "zod";
import { parseImportSource, suggestImportMapping } from "@/lib/tenant-csv-ui";

const required = ["firstName","lastName","email","externalSystem","externalCustomerId"];
const addressFields: Record<string,string[]> = {
  address:["adress","gatuadress","fakturaadress","address"],
  postalCode:["postnummer","postalcode"], city:["ort","postort","city"],
};
const fields = [...required,"phone",...Object.keys(addressFields)];
const text = z.string().trim().min(1).max(150);
const contact = z.object({
  firstName: text, lastName: text, email: z.string().trim().toLowerCase().max(254).email(),
  externalSystem: text, externalCustomerId: text, phone: z.string().trim().max(50),
});

export function parseContacts(csv: string) {
  const source = parseImportSource(csv);
  if (source.error) throw new Error(source.error);
  const mapping = suggestImportMapping(source.headers);
  for (const [key,names] of Object.entries(addressFields)) {
    const matches = source.headers.filter(h => names.includes(h.trim().toLowerCase()));
    if (matches.length > 1) throw new Error("Ange endast en kolumn per adressfält.");
    if (matches.length) mapping[key] = matches[0];
  }
  if (required.some(key => !mapping[key]) || source.headers.some(header => !fields.some(key => mapping[key] === header))) {
    throw new Error("Använd enbart kontaktmallens kolumner. Telefon och adressfält är valfria.");
  }
  return source.rows.map((row,index) => {
    const values = fields.map(key => [key,row[source.headers.indexOf(mapping[key])] ?? ""]);
    const result = contact.safeParse(Object.fromEntries(values));
    if (!result.success) throw new Error(`Kontrollera kontaktuppgifterna på datarad ${index+1}.`);
    const info: Record<string,string> = {};
    for (const key of Object.keys(addressFields)) {
      const field = row[source.headers.indexOf(mapping[key])]?.trim();
      if (!field) continue;
      if (field.length > 200 || (key === "postalCode" && !/^\d{5}$/.test(field.replace(/ /g,"")))) {
        throw new Error(`Kontrollera adressen på datarad ${index+1}.`);
      }
      info[key] = key === "postalCode" ? field.replace(/ /g,"") : field;
    }
    return { ...result.data, ...info };
  });
}
