"use server";

import { revokeApiKeyAction, type AdminFormState } from "../actions";
import { workspaceRecordId } from "@/lib/work-order-workspace";

export async function revokeApiKeyFormAction(_previous: AdminFormState, formData: FormData): Promise<AdminFormState> {
  if (!workspaceRecordId(formData.get("apiKeyId")) || formData.get("confirm") !== "yes") return { status: "error", message: "Bekräfta vilken nyckel som ska spärras." };
  try {
    await revokeApiKeyAction(formData);
    return { status: "success", message: "API-nyckeln är spärrad." };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "API-nyckeln kunde inte spärras." };
  }
}
