"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { updateStaffAccess } from "@/lib/repositories/admin-records";
import type { AdminFormState } from "../actions";

const staffAccessInput = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("reassign"), userId: z.string().min(1), roleId: z.string().min(1) }),
  z.object({ operation: z.literal("deactivate"), userId: z.string().min(1), confirm: z.literal("yes") }),
]);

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
      return { status: "error", message: "Välj en roll eller bekräfta avstängningen." };
    }
    const input = parsed.data;
    if (input.userId === actor.id) return { status: "error", message: "Du kan inte ändra din egen åtkomst här." };
    await updateStaffAccess({
      organizationId: actor.organizationId,
      actorUserId: actor.id,
      userId: input.userId,
      operation: input.operation,
      roleId: input.operation === "reassign" ? input.roleId : null,
    });
    revalidatePath("/admin/anvandare");
    return {
      status: "success",
      message: input.operation === "deactivate" ? "Personalkontot har stängts av." : "Organisationsrollen har ändrats.",
    };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Åtkomsten kunde inte ändras." };
  }
}
