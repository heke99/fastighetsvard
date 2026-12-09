"use client";

import type { ComponentProps } from "react";
import type { AdminFormState } from "@/app/admin/actions";
import { preparePropertyPhoto } from "@/lib/listing-file-conversion";
import { ActionForm } from "./ActionForm";

export function PropertyPhotoForm({ action, ...props }: ComponentProps<typeof ActionForm>) {
  async function saveProperty(previous: AdminFormState, data: FormData): Promise<AdminFormState> {
    const photo = data.get("photoFile");
    if (photo instanceof File && photo.size > 0) {
      try {
        data.set("photoFile", await preparePropertyPhoto(photo));
      } catch (error) {
        return { status: "error", message: error instanceof Error ? error.message : "Fastighetsfotot kunde inte förberedas." };
      }
    }
    return action(previous, data);
  }

  return <ActionForm {...props} action={saveProperty} />;
}
