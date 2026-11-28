import { z } from "zod";

export const MAINTENANCE_STAGING_BUCKET = "maintenance-staging";
export const MAX_MAINTENANCE_FILES = 5;
export const MAX_MAINTENANCE_FILE_BYTES = 10 * 1024 * 1024;
export const MAINTENANCE_FILE_EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
} as const;

export const maintenanceUploadFile = z.object({
  name: z.string().trim().min(1).max(200),
  type: z.enum(["image/jpeg", "image/png", "image/webp", "application/pdf"]),
  size: z.number().int().positive().max(MAX_MAINTENANCE_FILE_BYTES),
  sha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
});
export type MaintenanceUploadFile = z.infer<typeof maintenanceUploadFile>;
