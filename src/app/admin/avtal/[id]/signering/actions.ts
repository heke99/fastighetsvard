"use server";

import { revalidatePath } from "next/cache";
import { validSigningId } from "@/lib/signing-asset-route";
import { requirePermission } from "@/lib/auth";
import { finalizeSigningSource, publishSigningSource } from "@/lib/repositories/contract-signing-source";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { AdminFormState } from "@/app/admin/actions";

export async function publishSigningSourceAction(
  _previous: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const user = await requirePermission("contracts", "approve");
  const contractId = String(formData.get("contractId") ?? "");
  if (!user.organizationId || !validSigningId(contractId)) return { status: "error", message: "Avtalet hittades inte." };
  const source = formData.get("source");
  const attachments = formData.getAll("attachments").filter((file): file is File => file instanceof File && file.size > 0);
  if (!(source instanceof File) || !source.size) return { status: "error", message: "Välj avtalsfilen." };
  try {
    await publishSigningSource({
      organizationId: user.organizationId!, contractId, userId: user.id, files: [source, ...attachments],
    });
    revalidatePath("/admin/avtal");
    revalidatePath(`/admin/avtal/${contractId}/signering`);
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
  if (!user.organizationId || !validSigningId(contractId)) return { status: "error", message: "Avtalet hittades inte." };
  if (formData.get("confirm") !== "1") return { status: "error", message: "Bekräfta kontrasigneringen." };
  try {
    const versionId = String(formData.get("versionId") ?? "");
    if (!validSigningId(versionId)) return { status: "error", message: "Avtalsversionen saknas. Ladda om sidan." };
    await finalizeSigningSource(user.organizationId!, contractId, versionId);
    revalidatePath("/admin/avtal");
    revalidatePath(`/admin/avtal/${contractId}/signering`);
    revalidatePath(`/mina-sidor/avtal/${contractId}`);
    return { status: "success", message: "Avtalet har kontrasignerats. Slutfilen och signeringsbeviset är sparade." };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Kontrasigneringen misslyckades." };
  }
}

export async function extendPartialSigningAction(
  _previous: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  await requirePermission("contracts", "approve");
  const contractId = String(formData.get("contractId") ?? "");
  const versionId = String(formData.get("versionId") ?? "");
  if (formData.get("confirm") !== "1" || !/^[a-zA-Z0-9_-]{1,128}$/.test(contractId) ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(versionId)) {
    return { status: "error", message: "Bekräfta förlängningen för den aktuella avtalsversionen." };
  }
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("extend_partial_contract_signing", {
    p_contract_id: contractId, p_version_id: versionId,
  });
  if (error) {
    return { status: "error", message: "Förlängningen kunde inte sparas. Kontrollera att fristen har passerat och att avtalet har en aktiv reservation." };
  }
  revalidatePath("/admin/avtal");
  revalidatePath(`/admin/avtal/${contractId}/signering`);
  revalidatePath(`/mina-sidor/avtal/${contractId}`);
  return { status: "success", message: "Signeringsfristen har förlängts med sju dagar. Tidigare signaturer finns kvar." };
}

export async function closePartialSigningAction(
  _previous: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  await requirePermission("contracts", "approve");
  const contractId = String(formData.get("contractId") ?? "");
  const versionId = String(formData.get("versionId") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (formData.get("confirm") !== "1" || reason.length < 5 || reason.length > 500 ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(contractId) || !/^[a-zA-Z0-9_-]{1,128}$/.test(versionId)) {
    return { status: "error", message: "Bekräfta avslutet och ange en orsak på 5–500 tecken." };
  }
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.rpc("close_partial_contract_signing", {
    p_contract_id: contractId, p_version_id: versionId, p_reason: reason,
  });
  if (error) return { status: "error", message: "Signeringen kunde inte avslutas. Kontrollera att fristen har passerat och att avtalet fortfarande är delvis signerat." };
  revalidatePath("/admin/avtal");
  revalidatePath(`/admin/avtal/${contractId}/signering`);
  revalidatePath(`/mina-sidor/avtal/${contractId}`);
  return { status: "success", message: "Signeringen avslutades. Befintliga signaturer har bevarats." };
}
