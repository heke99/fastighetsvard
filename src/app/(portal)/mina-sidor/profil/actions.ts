"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import {
  updateMyProfile,
} from "@/lib/repositories/portal-records";

export interface ProfileFormState {
  status: "idle" | "error" | "success";
  message?: string;
  profile?: Record<string, string>;
  conflict?: boolean;
  fieldErrors?: Partial<Record<"firstName" | "lastName" | "phone" | "address" | "postalCode" | "city", string>>;
}

const schema = z.object({
  firstName: z.string().trim().min(1, "Ange ditt förnamn.").max(100, "Förnamnet får innehålla högst 100 tecken."),
  lastName: z.string().trim().min(1, "Ange ditt efternamn.").max(100, "Efternamnet får innehålla högst 100 tecken."),
  phone: z.string().trim().max(30, "Telefonnumret får innehålla högst 30 tecken.").optional(),
  address: z.string().trim().max(200, "Adressen får innehålla högst 200 tecken.").optional(),
  postalCode: z.string().trim().max(10, "Postnumret får innehålla högst 10 tecken.").optional(),
  city: z.string().trim().max(100, "Orten får innehålla högst 100 tecken.").optional(),
});

export async function updateProfileAction(
  _prev: ProfileFormState,
  formData: FormData
): Promise<ProfileFormState> {
  const user = await getCurrentUser();
  if (!user?.personId) return { status: "error", message: "Inloggning krävs." };

  const parsed = schema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    const fieldErrors: NonNullable<ProfileFormState["fieldErrors"]> = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0] as keyof typeof fieldErrors;
      if (field && !fieldErrors[field]) fieldErrors[field] = issue.message;
    }
    return { status: "error", message: "Kontrollera de markerade fälten. Dina uppgifter finns kvar i formuläret.", fieldErrors };
  }

  try {
    const labels = { firstName: "förnamn", lastName: "efternamn", phone: "telefon", address: "adress", postalCode: "postnummer", city: "ort" };
    const original = z.record(z.string(), z.string()).parse(JSON.parse(String(formData.get("original"))));
    const keys = Object.keys(labels) as Array<keyof typeof labels>;
    if (!keys.every(key => Object.hasOwn(original, key))) throw new Error("Profilversion saknas");
    const changes: Record<string, string> = {};
    for (const key of keys) {
      if (!formData.has(key)) continue;
      const next = parsed.data[key] ?? "";
      if (next !== original[key]) changes[key] = next;
    }
    const result = await updateMyProfile(user.personId, original, changes);
    if (result.conflict) {
      const fields = result.changed.map(key => labels[key as keyof typeof labels]).join(", ");
      return { status: "error", conflict: true, profile: result.profile,
        message: `Andra ändringar har gjorts i följande fält – ${fields}. Dina ändringar sparades inte. Läs in aktuell profil och kontrollera uppgifterna.` };
    }
    revalidatePath("/mina-sidor", "layout");
    return { status: "success", profile: result.profile };
  } catch {
    return { status: "error", message: "Sparningen kunde inte bekräftas. Dina uppgifter finns kvar i formuläret. Försök igen." };
  }
}
