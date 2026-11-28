"use server";
import { changeContractStatusAction, type AdminFormState } from "../actions";
export async function changeContractStatusFormAction(_previous: AdminFormState, data: FormData): Promise<AdminFormState> {
  if (["ACTIVE", "ARCHIVED"].includes(String(data.get("toStatus"))) && data.get("confirm") !== "1") return { status: "error", message: "Bekräfta statusändringen först." };
  try {
    await changeContractStatusAction(data);
    return { status: "success", message: "Avtalets status uppdaterades." };
  } catch {
    return { status: "error", message: "Avtalets status kunde inte ändras. Kontrollera behörigheten och ladda om aktuell status innan du försöker igen." };
  }
}
