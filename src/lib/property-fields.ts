import { z } from "zod";

export const propertyIdentityFields = {
  name: z.string().trim().min(1, "Namn krävs.").max(300),
  address: z.string().trim().min(1, "Adress krävs.").max(300),
  city: z.string().trim().min(1, "Ort krävs.").max(300),
};

const optionalText = z.string().trim().transform(value => value || null).optional();

export const propertyMetadataFields = {
  postalCode: optionalText,
  municipality: optionalText,
  energyClass: optionalText,
  emergencyPhone: optionalText,
};
