import { z } from "zod";

export const propertyConstructionYear = z.string().trim().refine((value) =>
  !value || (/^\d{4}$/.test(value) && Number(value) >= 1000 && Number(value) <= new Date().getFullYear() + 1),
"Ange ett giltigt fyrsiffrigt byggnadsår.").transform((value) => value ? Number(value) : null);
