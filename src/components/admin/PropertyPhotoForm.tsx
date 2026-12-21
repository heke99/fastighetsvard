"use client";

import { useState, type ComponentProps } from "react";
import type { AdminFormState } from "@/app/admin/actions";
import { listingFileAccept, preparePropertyPhoto } from "@/lib/listing-file-conversion";
import { ActionForm } from "./ActionForm";

export function PropertyPhotoInput({ propertyId }: { propertyId: string }) {
  const [empty, setEmpty] = useState(false);
  const help = `photo-help-${propertyId}`;
  return <>
    <input className="input" type="file" name="photoFile" accept={listingFileAccept("IMAGE")}
      aria-invalid={empty} aria-describedby={empty ? `${help} ${help}-error` : help}
      onChange={event => {
        const file = event.currentTarget.files?.[0];
        setEmpty(Boolean(file?.name && !file.size));
      }} />
    {empty && <span id={`${help}-error`} role="alert" className="form-error">Fastighetsfotot är tomt. Välj en annan bild.</span>}
  </>;
}

export function PropertyPhotoForm({ action, ...props }: ComponentProps<typeof ActionForm>) {
  async function saveProperty(previous: AdminFormState, data: FormData): Promise<AdminFormState> {
    const photo = data.get("photoFile");
    // Omit the browser placeholder before the server action can serialize it as a named blob.
    if (photo instanceof File && photo.name === "" && photo.size === 0) {
      data.delete("photoFile");
    } else if (photo instanceof File) {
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
