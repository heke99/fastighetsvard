import { z } from "zod";

export const WORK_ORDER_PHOTO_LIMIT = 5;
export const WORK_ORDER_PHOTO_MAX_BYTES = 10 * 1024 * 1024;
export const WORK_ORDER_PHOTO_PHASES = { BEFORE: "Före arbetet", AFTER: "Efter arbetet" } as const;
export type WorkOrderPhotoPhase = keyof typeof WORK_ORDER_PHOTO_PHASES;
export const WORK_ORDER_PHOTO_EXTENSIONS = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;
export const workOrderPhotoFile = z.object({
  id: z.string().uuid(), name: z.string().trim().min(1).max(200),
  type: z.enum(["image/jpeg", "image/png", "image/webp"]),
  size: z.number().int().positive().max(WORK_ORDER_PHOTO_MAX_BYTES),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
export type WorkOrderPhotoFile = z.infer<typeof workOrderPhotoFile>;
export type WorkOrderPhoto = { id: string; fileName: string; phase: WorkOrderPhotoPhase; sizeBytes: number; createdAt: string };
export const workOrderPhotoUrl = (workOrderId: string, id: string, preview = false) =>
  `/api/work-orders/${encodeURIComponent(workOrderId)}/photos/${encodeURIComponent(id)}${preview ? "?visning=bild" : ""}`;
