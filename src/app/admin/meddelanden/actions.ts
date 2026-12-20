"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { previewStaffMessage, sendStaffMessage, StaffMessageError } from "@/lib/repositories/staff-messages";
import { hasUnfilledMessageTemplate, sameStaffMessageDraft, type StaffMessageFormState } from "@/lib/staff-messages";

const draftSchema = z.object({
  propertyId: z.string().min(1, "Välj fastighet.").max(128),
  buildingId: z.string().max(128).optional(),
  subject: z.string().trim().min(1, "Ange en rubrik.").max(200, "Rubriken får ha högst 200 tecken."),
  body: z.string().trim().min(1, "Skriv ett meddelande.").max(8000, "Meddelandet får ha högst 8 000 tecken."),
  important: z.boolean(),
});

export async function staffMessageFormAction(previous: StaffMessageFormState, form: FormData): Promise<StaffMessageFormState> {
  const parsed = draftSchema.safeParse({ propertyId: form.get("propertyId"), buildingId: form.get("buildingId") || undefined, subject: form.get("subject"), body: form.get("body"), important: form.get("important") === "yes" });
  if (!parsed.success) return { ...previous, status: "error", message: parsed.error.issues[0]?.message ?? "Kontrollera meddelandet." };
  if (hasUnfilledMessageTemplate(parsed.data.subject) || hasUnfilledMessageTemplate(parsed.data.body)) return { ...previous, status: "error", message: hasUnfilledMessageTemplate(parsed.data.subject) ? "Fyll i mallfältet i rubriken och ta bort dubbla klamrar." : "Fyll i alla mallfält i meddelandet och ta bort dubbla klamrar." };
  try {
    if (form.get("intent") === "preview") return { status: "preview", preview: await previewStaffMessage(parsed.data) };
    const recipientPage = form.get("recipientPage");
    if (recipientPage !== null) {
      const page = z.coerce.number().int().min(1).max(42949672).parse(recipientPage);
      if (!previous.preview || !sameStaffMessageDraft(parsed.data, previous.preview.draft)) {
        throw new StaffMessageError("Granska det aktuella meddelandet innan du byter mottagarsida.", true);
      }
      const preview = await previewStaffMessage(parsed.data, page);
      if (preview.snapshot !== previous.preview.snapshot) {
        throw new StaffMessageError("Mottagarna har ändrats. Granska målgruppen på nytt innan du skickar.", true);
      }
      return { status: "preview", preview };
    }
    const intent = z.object({ operationId: z.uuid(), snapshot: z.string().regex(/^[a-f0-9]{64}$/), confirm: z.literal("yes"), intent: z.literal("send") }).safeParse(Object.fromEntries(form));
    if (!intent.success) return { ...previous, status: "error", message: "Granska mottagarna och bekräfta utskicket innan du skickar." };
    if (!previous.preview || previous.preview.snapshot !== intent.data.snapshot || !sameStaffMessageDraft(parsed.data, previous.preview.draft)) {
      throw new StaffMessageError("Granska aktuell text och mottagare på nytt innan du skickar.", true);
    }
    const receipt = await sendStaffMessage(parsed.data, intent.data.snapshot, intent.data.operationId);
    revalidatePath("/admin/meddelanden");
    revalidatePath("/mina-sidor");
    revalidatePath("/mina-sidor/meddelanden");
    return { status: "success", receipt };
  } catch (error) {
    return { status: "error", preview: error instanceof StaffMessageError && error.requiresPreview ? undefined : previous.preview,
      message: error instanceof Error ? error.message : "Utskicket kunde inte bekräftas. Kontrollera utskickshistoriken innan du skickar igen." };
  }
}
