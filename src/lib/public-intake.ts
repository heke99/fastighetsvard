import { z } from "zod";

export const intakeKinds = ["maintenance", "interest"] as const;
export type IntakeKind = (typeof intakeKinds)[number];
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
  masterKey: z.enum(["yes","no"]),
  description: z.string().trim().min(10).max(4000),
}).refine(data => data.commonArea === "yes" || data.apartmentNumber.length > 0, { path: ["apartmentNumber"], message: "Ange lägenhetsnummer." });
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
