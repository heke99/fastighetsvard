"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import {
  getMyProfile,
  updateMyProfile,
} from "@/lib/repositories/portal-records";

export interface ProfileFormState {
  status: "idle" | "error" | "success";
  message?: string;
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
    const before = await getMyProfile(user.personId);
    await updateMyProfile(user.personId, {
    firstName: parsed.data.firstName,
    lastName: parsed.data.lastName,
    phone: parsed.data.phone || null,
    address: parsed.data.address || null,
    postalCode: parsed.data.postalCode || null,
    city: parsed.data.city || null,
  });
    await audit({
    organizationId: user.organizationId,
    userId: user.id,
    action: "profile_updated",
    entityType: "person",
    entityId: user.personId,
    before: { phone: before?.phone, address: before?.address },
    after: parsed.data,
    });
  } catch {
    return { status: "error", message: "Sparningen kunde inte bekräftas. Dina uppgifter finns kvar i formuläret. Försök igen." };
  }

  revalidatePath("/mina-sidor", "layout");
  return { status: "success" };
}
