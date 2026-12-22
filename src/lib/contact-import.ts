import { z } from "zod";
import { parseImportSource, suggestImportMapping } from "@/lib/tenant-csv-ui";

const required = ["firstName","lastName","email","externalSystem","externalCustomerId"];
const fields = [...required,"phone"];
const text = z.string().trim().min(1).max(150);
const contact = z.object({
  firstName: text, lastName: text, email: z.string().trim().toLowerCase().max(254).email(),
  externalSystem: text, externalCustomerId: text, phone: z.string().trim().max(50),
});

export function parseContacts(csv: string) {
  const source = parseImportSource(csv);
  if (source.error) throw new Error(source.error);
  const mapping = suggestImportMapping(source.headers);
  if (required.some(key => !mapping[key]) || source.headers.some(header => !fields.some(key => mapping[key] === header))) {
    throw new Error("Använd enbart kontaktmallens kolumner. Alla fält utom telefon är obligatoriska.");
  }
  return source.rows.map((row,index) => {
    const values = fields.map(key => [key,row[source.headers.indexOf(mapping[key])] ?? ""]);
    const result = contact.safeParse(Object.fromEntries(values));
    if (!result.success) throw new Error(`Kontrollera kontaktuppgifterna på datarad ${index+1}.`);
    return result.data;
  });
}
