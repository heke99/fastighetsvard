"use server";

import { changeApplicationStatusAction, sendOfferAction, type AdminFormState } from "../actions";

export async function changeApplicationStatusFormAction(_previous: AdminFormState, formData: FormData): Promise<AdminFormState> {
  const target = formData.get("toStatus");
  if ((target === "NOT_QUALIFIED" || target === "CLOSED") && formData.get("confirm") !== "yes") {
    return { status: "error", message: "Bekräfta att du vill avsluta bedömningen innan du fortsätter." };
  }
  try {
    await changeApplicationStatusAction(formData);
    return { status: "success", message: "Ansökan har uppdaterats." };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Ansökan kunde inte uppdateras. Ladda om och försök igen." };
  }
}

export async function sendApplicationOfferFormAction(previous: AdminFormState, formData: FormData): Promise<AdminFormState> {
  if (formData.get("confirm") !== "yes") return { status: "error", message: "Bekräfta att du vill skicka erbjudandet." };
  try {
    return await sendOfferAction(previous, formData);
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Erbjudandet kunde inte skickas." };
  }
}
