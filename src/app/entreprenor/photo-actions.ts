"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { finalizeWorkOrderPhotos, prepareWorkOrderPhotos } from "@/lib/repositories/work-order-photos";
import { WORK_ORDER_PHOTO_LIMIT, workOrderPhotoFile } from "@/lib/work-order-photos";

const workOrderId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const preparation = z.object({ workOrderId, phase: z.enum(["BEFORE", "AFTER"]), files: z.array(workOrderPhotoFile).min(1).max(WORK_ORDER_PHOTO_LIMIT) });
const finalization = z.object({ workOrderId, claims: z.array(z.string().min(1).max(3000)).min(1).max(WORK_ORDER_PHOTO_LIMIT) });

export async function prepareWorkOrderPhotosAction(input: unknown) {
  const parsed = preparation.safeParse(input);
  if (!parsed.success) return { status: "error" as const, message: "Välj högst fem JPG-, PNG- eller WebP-bilder på högst 10 MB vardera." };
  try {
    const { workOrderId: id, phase, files } = parsed.data;
    return { status: "ready" as const, uploads: await prepareWorkOrderPhotos(id, phase, files) };
  } catch (error) {
    return { status: "error" as const, message: error instanceof Error ? error.message : "Bilderna kunde inte förberedas. Ditt urval finns kvar." };
  }
}

export async function finalizeWorkOrderPhotosAction(input: unknown) {
  const parsed = finalization.safeParse(input);
  if (!parsed.success) return { status: "error" as const, savedIds: [] as string[], message: "Uppladdningen är ogiltig. Välj bilderna igen." };
  try {
    const result = await finalizeWorkOrderPhotos(parsed.data.workOrderId, parsed.data.claims);
    if (result.savedIds.length) { revalidatePath("/entreprenor"); revalidatePath("/admin/arbetsorder"); }
    const failed = result.failedIds.length + result.invalid;
    return { status: failed ? "error" as const : "success" as const, savedIds: result.savedIds,
      message: failed ? "Alla bilder kunde inte sparas. De kvarvarande filerna finns kvar för ett nytt försök." : "Bilderna är sparade på arbetsordern." };
  } catch {
    return { status: "error" as const, savedIds: [] as string[], message: "Svaret uteblev. Försök igen med samma bilder; redan sparade bilder läggs inte till igen." };
  }
}
