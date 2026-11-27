"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { finalizeSigningSource, publishSigningSource } from "@/lib/repositories/contract-signing-source";
import type { AdminFormState } from "@/app/admin/actions";

export async function publishSigningSourceAction(
  _previous: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const user = await requirePermission("contracts", "approve");
  const contractId = String(formData.get("contractId") ?? "");
  const source = formData.get("source");
  const attachments = formData.getAll("attachments").filter((file): file is File => file instanceof File && file.size > 0);
  if (!(source instanceof File) || !source.size) return { status: "error", message: "Välj avtalsfilen." };
  try {
    await publishSigningSource({
      organizationId: user.organizationId!, contractId, userId: user.id, files: [source, ...attachments],
    });
    revalidatePath("/admin/avtal");
    revalidatePath(`/mina-sidor/avtal/${contractId}`);
    return { status: "success", message: "Avtalsversionen har publicerats för signering." };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Underlaget kunde inte sparas." };
  }
}

export async function finalizeSigningSourceAction(
  _previous: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const user = await requirePermission("contracts", "approve");
  const contractId = String(formData.get("contractId") ?? "");
  if (formData.get("confirm") !== "1") return { status: "error", message: "Bekräfta kontrasigneringen." };
  try {
    await finalizeSigningSource(user.organizationId!, contractId);
    revalidatePath("/admin/avtal");
    revalidatePath(`/admin/avtal/${contractId}/signering`);
    revalidatePath(`/mina-sidor/avtal/${contractId}`);
    return { status: "success", message: "Avtalet har kontrasignerats. Slutfilen och signeringsbeviset är sparade." };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Kontrasigneringen misslyckades." };
  }
}
