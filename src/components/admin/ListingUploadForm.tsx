"use client";

import type { ReactNode } from "react";
import { prepareListingMediaAction, type AdminFormState } from "@/app/admin/actions";
import { LISTING_STAGE_BUCKET, type ListingMediaKind } from "@/lib/listing-upload";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { ActionForm } from "./ActionForm";

function getFiles(formData: FormData, field: string, kind: ListingMediaKind) {
  const entries = formData.getAll(field);
  formData.delete(field);
  return entries.flatMap((file) =>
    file instanceof File && file.size > 0 ? [{ file, kind }] : [],
  );
}

export function ListingUploadForm({ action, submitLabel, children }: {
  action: (state: AdminFormState, formData: FormData) => Promise<AdminFormState>;
  submitLabel: string;
  children: ReactNode;
}) {
  async function submit(state: AdminFormState, formData: FormData): Promise<AdminFormState> {
    const files = [
      ...getFiles(formData, "images", "IMAGE"),
      ...getFiles(formData, "floorplans", "FLOORPLAN"),
    ];
    if (files.length > 0) {
      const unitId = String(formData.get("unitId") ?? "");
      const listingId = String(formData.get("listingId") ?? "") || undefined;
      try {
        const prepared = await prepareListingMediaAction({
          unitId,
          listingId,
          files: files.map(({ file, kind }) => ({ name: file.name, type: file.type, size: file.size, kind })),
        });
        if (!prepared.uploads) return { status: "error", message: prepared.error };
        const staging = createBrowserSupabaseClient().storage.from(LISTING_STAGE_BUCKET);
        await Promise.allSettled(prepared.uploads.map(async ({ path, token, ticket }, index) => {
          formData.append("listingMediaTicket", ticket);
          const file = files[index].file;
          await staging.uploadToSignedUrl(path, token, file, { contentType: file.type, upsert: false });
        }));
      } catch {
        return { status: "error", message: "Bilduppladdningen kunde inte förberedas. Försök igen." };
      }
    }
    return action(state, formData);
  }

  return <ActionForm action={submit} submitLabel={submitLabel}>{children}</ActionForm>;
}
