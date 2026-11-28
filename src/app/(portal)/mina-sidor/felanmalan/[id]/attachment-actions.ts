"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { MAX_MAINTENANCE_FILES, maintenanceUploadFile } from "@/lib/maintenance-upload";
import { finalizeMaintenanceUploads, getMaintenanceUploadTarget, prepareMaintenanceUploads } from "@/lib/repositories/maintenance-files";

const context = z.object({ requestId: z.string().min(1).max(100), operationId: z.string().uuid() });
const preparation = context.extend({
  files: z.array(maintenanceUploadFile.extend({
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    slot: z.number().int().min(0).max(MAX_MAINTENANCE_FILES - 1).optional(),
  })).min(1).max(MAX_MAINTENANCE_FILES),
});
const finalization = context.extend({ claims: z.array(z.string().min(1).max(2000)).min(1).max(MAX_MAINTENANCE_FILES) });

export async function prepareExistingMaintenanceUploadAction(input: unknown) {
  try {
    const user = await getCurrentUser();
    if (!user?.organizationId || !user.personId) return { status: "error" as const, message: "Logga in för att lägga till bilagor." };
    const parsed = preparation.safeParse(input);
    if (!parsed.success) return { status: "error" as const, message: "Välj högst fem giltiga filer på högst 10 MB vardera." };
    const { requestId, operationId, files } = parsed.data;
    if (new Set(files.map(file => file.sha256)).size !== files.length) return { status: "error" as const, message: "Samma fil finns flera gånger i urvalet. Ta bort dubbletten." };
    const target = await getMaintenanceUploadTarget(user.organizationId, user.personId, requestId);
    if (!target) return { status: "error" as const, message: "Felanmälan hittades inte." };

    const documentId = (slot: number) => `${requestId}-attachment-${slot}`;
    const occupied = new Map(target.documents.map(document => [document.id, document]));
    const selectedSlots = new Set<number>();
    const slots: number[] = [];
    let newSlots = 0;
    for (const file of files) {
      const existing = target.documents.find(document => document.sha256 === file.sha256);
      const existingSlot = existing ? Array.from({ length: MAX_MAINTENANCE_FILES }, (_, slot) => slot).find(slot => documentId(slot) === existing.id) : undefined;
      if (existing && existingSlot === undefined) return { status: "error" as const, message: "En vald fil finns redan i ärendet. Ta bort den ur urvalet." };
      const isFree = (slot: number) => !occupied.has(documentId(slot)) && !selectedSlots.has(slot);
      const slot = existingSlot ?? (file.slot !== undefined && isFree(file.slot) ? file.slot
        : Array.from({ length: MAX_MAINTENANCE_FILES }, (_, index) => index).find(isFree));
      if (slot === undefined || (existingSlot === undefined && ++newSlots > Math.max(0, MAX_MAINTENANCE_FILES - target.documents.length))) {
        return { status: "error" as const, message: "Ärendet har redan fem bilagor. Öppna de sparade bilagorna eller kontakta förvaltaren om fler behövs." };
      }
      selectedSlots.add(slot);
      slots.push(slot);
    }
    const uploads = await prepareMaintenanceUploads({ organizationId: user.organizationId, personId: user.personId, operationId, requestId }, files, slots);
    return { status: "ready" as const, uploads, slots };
  } catch {
    return { status: "error" as const, message: "Bilagorna kunde inte förberedas. Ditt filurval finns kvar. Försök igen." };
  }
}

export async function finalizeExistingMaintenanceUploadAction(input: unknown) {
  try {
    const user = await getCurrentUser();
    if (!user?.organizationId || !user.personId) return { status: "error" as const, message: "Logga in för att lägga till bilagor.", uploadedSlots: [] as number[] };
    const parsed = finalization.safeParse(input);
    if (!parsed.success) return { status: "error" as const, message: "Bilageuppladdningen är ogiltig. Välj filerna igen.", uploadedSlots: [] as number[] };
    const { requestId, operationId, claims } = parsed.data;
    const target = await getMaintenanceUploadTarget(user.organizationId, user.personId, requestId);
    if (!target) return { status: "error" as const, message: "Felanmälan hittades inte.", uploadedSlots: [] as number[] };
    const result = await finalizeMaintenanceUploads({
      organizationId: user.organizationId, personId: user.personId, uploadedByUserId: user.id,
      requestId, operationId, propertyId: target.propertyId, unitId: target.unitId ?? undefined,
      claims, requireRequestBinding: true,
    });
    revalidatePath(`/mina-sidor/felanmalan/${encodeURIComponent(requestId)}`);
    revalidatePath("/mina-sidor/dokument");
    revalidatePath("/admin/felanmalan");
    return { status: result.failed ? "error" as const : "success" as const, uploadedSlots: result.uploadedSlots,
      message: result.failed ? "Alla bilagor kunde inte sparas. De kvarvarande filerna finns kvar för ett nytt försök." : "Bilagorna är sparade i ärendet." };
  } catch {
    return { status: "error" as const, message: "Svaret uteblev. Försök igen med samma filer; redan sparade bilagor läggs inte till igen.", uploadedSlots: [] as number[] };
  }
}
