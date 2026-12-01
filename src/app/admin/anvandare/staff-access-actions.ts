"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requirePermission } from "@/lib/auth";
import { updateStaffAccess } from "@/lib/repositories/admin-records";
import type { AdminFormState } from "../actions";

const staffAccessInput = z.object({
  operation: z.literal("deactivate"), userId: z.string().min(1), confirm: z.literal("yes"),
});

export async function updateStaffAccessAction(
  _previous: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  try {
    const actor = await requirePermission("users", "update");
    if (!actor.organizationId || !actor.roleSlugs.includes("superadmin")) {
      return { status: "error", message: "En superadmin behöver ändra personalens åtkomst." };
    }
    const parsed = staffAccessInput.safeParse(Object.fromEntries(formData));
    if (!parsed.success) {
      return { status: "error", message: "Bekräfta att kontot ska stängas av." };
    }
    const input = parsed.data;
    if (input.userId === actor.id) return { status: "error", message: "Du kan inte ändra din egen åtkomst här." };
    await updateStaffAccess({
      organizationId: actor.organizationId,
      actorUserId: actor.id,
      userId: input.userId,
      operation: input.operation,
      roleId: null,
    });
    revalidatePath("/admin/anvandare");
    return {
      status: "success",
      message: "Personalkontot har stängts av.",
    };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Åtkomsten kunde inte ändras." };
  }
}

export type StaffRoleReview = {
  version: string;
  active: boolean;
  before: StaffRoleAssignment[];
  after: StaffRoleAssignment[];
};

type StaffRoleAssignment = {
  roleName: string;
  propertyId: string | null;
  propertyName: string | null;
  permissions: string[];
};

export type StaffRoleReviewState =
  | { status: "idle" }
  | { status: "review"; review: StaffRoleReview; roleId: string; removeIds: string[] }
  | { status: "error" | "success"; message: string };

const roleReviewInput = z.object({
  intent: z.enum(["review", "confirm"]),
  userId: z.string().min(1).max(128),
  roleId: z.string().min(1).max(128),
  removeIds: z.array(z.string().min(1).max(128)).max(100),
  version: z.string().regex(/^[a-f0-9]{64}$/).or(z.literal("")),
});

export async function reviewStaffRoleChangeAction(_previous: StaffRoleReviewState, form: FormData): Promise<StaffRoleReviewState> {
  try {
    const actor = await requirePermission("users", "update");
    const input = roleReviewInput.safeParse({
      intent: form.get("intent"), userId: form.get("userId"), roleId: form.get("roleId"),
      removeIds: form.getAll("removePropertyAssignment"), version: form.get("version"),
    });
    if (!actor.organizationId || !actor.roleSlugs.includes("superadmin")) {
      return { status: "error", message: "En superadmin behöver ändra personalens åtkomst." };
    }
    if (input.success && input.data.userId === actor.id) return { status: "error", message: "Du kan inte ändra din egen åtkomst här." };
    if (!input.success || (input.data.intent === "confirm" && !input.data.version)) {
      return { status: "error", message: "Välj en roll och granska åtkomsten före bekräftelse." };
    }
    const { intent, userId, roleId, version } = input.data;
    const removeIds = [...new Set(input.data.removeIds)].sort();
    const { data, error } = await createAdminClient().rpc("review_staff_role_change", {
      p_organization_id: actor.organizationId, p_actor_user_id: actor.id, p_user_id: userId,
      p_role_id: roleId, p_remove_property_assignments: removeIds, p_reviewed_version: intent === "confirm" ? version : null,
    });
    if (error?.code === "PT409" || error?.code === "23505") return { status: "error", message: "Personalens åtkomst har ändrats. Granska på nytt innan du bekräftar." };
    if (error?.message === "last_active_superadmin") return { status: "error", message: "Det måste finnas minst en aktiv superadmin." };
    if (error || !data) return { status: "error", message: "Åtkomsten kunde inte läsas eller ändras. Kontrollera rollen och försök igen." };
    if (intent === "review") return { status: "review", review: data as StaffRoleReview, roleId, removeIds };
    if (data.saved !== true) return { status: "error", message: "Ändringen kunde inte bekräftas. Kontrollera den aktuella åtkomsten." };
    revalidatePath("/admin/anvandare");
    return { status: "success", message: "Personalens åtkomst har uppdaterats." };
  } catch {
    return { status: "error", message: "Åtkomsten kunde inte läsas eller ändras." };
  }
}
