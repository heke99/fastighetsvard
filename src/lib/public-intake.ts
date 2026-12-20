import { z } from "zod";

export const intakeKinds = ["maintenance", "interest"] as const;
export type IntakeKind = (typeof intakeKinds)[number];
const maintenanceDescriptionLength = { min: 10, max: 4000 };

const contactFieldErrors = {
  name: "Ange ditt namn med minst två tecken.",
  email: "Ange en giltig e-postadress.",
  phone: "Ange ett telefonnummer med 5–15 siffror.",
};
const intakeFieldErrors: Record<IntakeKind, Record<string, string>> = {
  maintenance: {
    ...contactFieldErrors,
    city: "Ange orten där felet finns.",
    address: "Ange gatuadressen där felet finns.",
    apartmentNumber: "Ange lägenhets- eller objektnumret med högst 40 tecken.",
    commonArea: "Välj var felet finns.",
    masterKey: "Välj Ja eller Nej.",
    description: `Beskriv felet med ${maintenanceDescriptionLength.min}–4 000 tecken.`,
  },
  interest: {
    ...contactFieldErrors,
    city: "Välj en ort eller Valfri ort.",
    rooms: "Välj antal rum eller lämna fältet tomt.",
    maxRent: "Ange ett helt belopp mellan 0 och 1 000 000 kronor.",
    moveIn: "Ange när du vill flytta med högst 40 tecken.",
    householdSize: "Ange ett helt antal mellan 1 och 30 personer.",
    wishes: "Beskriv dina önskemål med högst 2 000 tecken.",
  },
};

export function publicIntakeFieldErrors(kind: IntakeKind, issues: ReadonlyArray<{ path: readonly PropertyKey[] }>) {
  const messages = intakeFieldErrors[kind];
  return Object.fromEntries(issues.flatMap(({ path: [field] }) =>
    typeof field === "string" && Object.hasOwn(messages, field) ? [[field, messages[field]]] : [],
  ));
}

const common = z.object({
  operationId: z.string().uuid(),
  name: z.string().trim().min(2).max(150),
  email: z.string().trim().email().max(254).transform(s => s.toLowerCase()),
  phone: z.string().trim().min(5).max(40).regex(/^\+?[0-9() .-]+$/).refine(value => value.replace(/\D/g, "").length >= 5 && value.replace(/\D/g, "").length <= 15, "Ange ett giltigt telefonnummer."),
  website: z.string().max(0),
});
export const maintenanceIntakeSchema = common.extend({
  city: z.string().trim().min(1).max(100),
  address: z.string().trim().min(2).max(200),
  apartmentNumber: z.string().trim().max(40),
  commonArea: z.enum(["yes","no"]),
  masterKey: z.enum(["yes","no"]).optional(),
  description: z.string().trim().min(maintenanceDescriptionLength.min).max(maintenanceDescriptionLength.max),
}).refine(data => data.commonArea === "yes" || data.apartmentNumber.length > 0, { path: ["apartmentNumber"], message: "Ange lägenhetsnummer." })
  .refine(data => data.commonArea === "yes" || data.masterKey !== undefined, {path:["masterKey"], message:"Välj Ja eller Nej."})
  .transform(data => data.commonArea === "yes" ? { ...data, apartmentNumber: "", masterKey: "no" as const } : data);
const optionalInteger = (max: number, min = 0) => z.union([z.literal(""),z.string().regex(/^\d+$/).refine(s => Number(s)>=min && Number(s)<=max)]);
export const interestIntakeSchema = common.extend({
  city: z.enum(["Vadstena","Skänninge","Boxholm","Valfri ort"]),
  rooms: z.enum(["","1","2","3","4","5+"]),
  maxRent: optionalInteger(1000000),
  moveIn: z.string().max(40),
  householdSize: optionalInteger(30,1),
  wishes: z.string().trim().max(2000),
  listingSlug: z.string().max(200),
});
export type PublicIntakeState = { status: "idle" | "error" | "saved"; message?: string; fields?: Record<string,string>; reference?: string };
