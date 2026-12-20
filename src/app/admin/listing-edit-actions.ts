"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { listingDeadline } from "@/lib/listing-deadline";
import type { AdminFormState } from "./actions";
import { requireOperationalPermission, requirePermission } from "@/lib/auth";
import { propertyScopeForPermission } from "@/lib/permissions";
import { listingTargetInScope } from "@/lib/repositories/operational-property";
import { detectImageMimeType } from "@/lib/repositories/listing-media";
import { ListingImageBusyError, validateListingImage } from "@/lib/listing-image-variants";
import { LISTING_MEDIA_MAX_PIXELS } from "@/lib/listing-upload";
import { propertyConstructionYear } from "@/lib/property-construction-year";
import { propertyIdentityFields, propertyMetadataFields } from "@/lib/property-fields";
import { PROPERTY_PHOTO_BUCKET, PROPERTY_PHOTO_MAX_BYTES, propertyPhotoId, propertyPhotoPath, propertyPhotoStorageKey } from "@/lib/property-photo";
import { createAdminClient } from "@/lib/supabase/admin";

const required = z.string().trim().min(1, "Fyll i alla obligatoriska fält.").max(300);
const amount = (max: number) => z.string().trim().refine((value) => {
  if (!value) return true;
  const normalized = value.replace(",", ".");
  const number = Number(normalized);
  return /^\d+(?:\.\d{1,2})?$/.test(normalized) && number > 0 && number <= max;
}, "Ange ett positivt belopp med högst två decimaler.").transform((value) => value ? Number(value.replace(",", ".")) : null);

const photoUrl = z.string().trim().max(2000).refine((value) => {
  if (!value || /^\/api\/media\/fastighet\/[a-zA-Z0-9_-]{1,128}\/[a-f0-9-]{36}$/.test(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}, "Ange en giltig HTTPS-adress för fastighetsfotot.").transform((value) => value || null);

const expectedUpdatedAt=z.string().min(10).max(40).refine(v=>/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z?$/.test(v)&&Number.isFinite(Date.parse(v.endsWith("Z")?v:v+"Z")),"Ladda om sidan innan du sparar.");
const propertyInput = z.object({
  expectedUpdatedAt,
  id: required, name: z.string(), address: z.string(), city: z.string(), photoUrl,
  ...propertyMetadataFields,
  designation: z.string().trim().max(300).transform((value) => value || null),
  yearBuilt: z.string().trim(),
  publiclyListed: z.literal("1").optional().transform((value) => value === "1"),
});
const propertyIdentity = z.object(propertyIdentityFields);
const unitInput = z.object({
  expectedUpdatedAt,
  id: required, address: required, city: required,
  rent: amount(9_999_999_999.99), price: amount(999_999_999_999.99),
});
const optionalDate=z.string().trim().refine(v=>!v||(/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v),"Ange ett giltigt datum.");
const listingInput = z.object({
  expectedUpdatedAt,
  id: required, title: z.string().trim().min(3, "Rubriken behöver minst 3 tecken.").max(300),
  rent: amount(9_999_999_999.99), price: amount(999_999_999_999.99),
  applicationDeadline:optionalDate.transform(v=>v?listingDeadline(v):null),
  moveInDate:optionalDate.transform(v=>v?v+"T00:00:00Z":null),
  contactName:z.string().trim().max(200).transform(v=>v||null),
  contactEmail:z.string().trim().max(200).refine(v=>!v||z.string().email().safeParse(v).success,"Ogiltig e-post.").transform(v=>v||null),
  contactPhone:z.string().trim().max(40).transform(v=>v||null),
  description: z.string().trim().min(10, "Beskrivningen behöver minst 10 tecken.").max(10000),
});

const adminPaths = {
  property: "/admin/fastigheter",
  unit: "/admin/objekt",
  listing: "/admin/annonser",
} as const;

async function updateRecord(input: {
  type: keyof typeof adminPaths;
  organizationId: string;
  userId: string;
  id: string;
  values: Record<string, string | number | boolean | null>;
}): Promise<AdminFormState> {
  const { data, error } = await createAdminClient().rpc("edit_listing_record_versioned", {
    p_organization_id: input.organizationId,
    p_user_id: input.userId,
    p_record_type: input.type,
    p_record_id: input.id,
    p_values: input.values,
  });
  if (error) {
    const message = error.message === "published_listing_amount_required"
      ? "En publicerad annons behöver objektets hyra eller försäljningspris."
      : error.code === "PT409" || error.code === "40001" ? "Posten har ändrats av någon annan. Dina ändringar sparades inte. Kopiera det du vill behålla och ladda om sidan." : "Posten kunde inte uppdateras.";
    return { status: "error", message };
  }
  if (!data || typeof data.updatedAt !== "string") return { status: "error", message: "Posten hittades inte." };
  revalidatePath(adminPaths[input.type]);
  revalidatePath(`${adminPaths[input.type]}/${encodeURIComponent(input.id)}`);
  return { status: "success", message: "Ändringarna sparades.", data: { updatedAt: data.updatedAt } };
}

export async function updatePropertyAction(_state: AdminFormState, formData: FormData): Promise<AdminFormState> {
  try {
    const user = await requirePermission("properties", "update");
    const parsed = propertyInput.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { status: "error", message: "Kontrollera de markerade fälten.", fieldErrors: Object.fromEntries(parsed.error.issues.map(issue => [issue.path.join("."), [issue.message]])) };
    const { id, yearBuilt, ...fields } = parsed.data;
    const organizationId = user.organizationId!;
    const year = propertyConstructionYear.safeParse(yearBuilt);
    const identity = propertyIdentity.safeParse(fields);
    const identityErrors = identity.success ? [] : identity.error.issues;
    const invalidIdentityFields = new Set(identityErrors.map(issue => issue.path[0] as keyof typeof propertyIdentityFields));
    const values = {
      ...fields,
      name: invalidIdentityFields.has("name") ? fields.name : fields.name.trim(),
      address: invalidIdentityFields.has("address") ? fields.address : fields.address.trim(),
      city: invalidIdentityFields.has("city") ? fields.city : fields.city.trim(),
      ...(year.success ? { yearBuilt: year.data } : {}),
    };
    if (!year.success || !identity.success) {
      const fieldErrors = Object.fromEntries(identityErrors.map(issue => [issue.path.join("."), [issue.message]]));
      if (!year.success) fieldErrors.yearBuilt = year.error.issues.map(issue => issue.message);
      const invalid = { status: "error" as const, message: "Kontrollera de markerade fälten.", fieldErrors };
      if (fields.publiclyListed) return invalid;

      // An older record can keep its existing invalid identity or year while
      // hidden. The write must still match the editor's exact version.
      const { data: current, error } = await createAdminClient().from("Property").select("name,address,city,yearBuilt")
        .eq("organizationId", organizationId).eq("id", id).maybeSingle();
      if (error || !current) return { status: "error", message: "Fastigheten hittades inte." };
      if ((!year.success && (current.yearBuilt === null || String(current.yearBuilt) !== yearBuilt))
        || [...invalidIdentityFields].some(field => current[field] !== fields[field])) return invalid;
    }
    const upload = formData.get("photoFile");
    if (upload instanceof File && upload.name && upload.size === 0) {
      return { status: "error", message: "Fastighetsfotot är tomt. Välj en annan bild." };
    }
    if (upload instanceof File && upload.size > 0) {
      if (!propertyPhotoId.test(id) || upload.size > PROPERTY_PHOTO_MAX_BYTES) {
        return { status: "error", message: "Välj ett fastighetsfoto på högst 4 MB." };
      }
      const admin = createAdminClient();
      const { data: property, error: lookupError } = await admin.from("Property").select("id,updatedAt")
        .eq("organizationId", organizationId).eq("id", id).maybeSingle();
      if (lookupError || !property) return { status: "error", message: "Fastigheten hittades inte." };

      if (String(property.updatedAt).replace(/Z$/,"")!==values.expectedUpdatedAt.replace(/Z$/,"")) return {status:"error",message:"Fastigheten har ändrats. Ladda om innan du väljer ett nytt foto."};
      const bytes = Buffer.from(await upload.arrayBuffer());
      const contentType = detectImageMimeType(bytes);
      try {
        if (!contentType || !await validateListingImage(bytes)) {
          return { status: "error", message: `Välj en giltig bild i JPEG-, PNG-, WebP- eller AVIF-format på högst ${LISTING_MEDIA_MAX_PIXELS / 1_000_000} megapixlar.` };
        }
      } catch (error) {
        if (error instanceof ListingImageBusyError) return { status: "error", message: "Bildbehandlingen är tillfälligt upptagen. Försök igen." };
        throw error;
      }

      const token = randomUUID();
      const key = propertyPhotoStorageKey(id, token);
      // Register cleanup before uploading. The versioned command adopts the
      // photo and removes this queue entry in the same database transaction.
      const { error: queueError } = await admin.from("ListingMediaDeletion").insert({
        storageKey: key, notBefore: new Date(Date.now() + 3_600_000).toISOString(),
      });
      if (queueError) return { status: "error", message: "Fastighetsfotot kunde inte förberedas. Försök igen." };
      const { error } = await admin.storage.from(PROPERTY_PHOTO_BUCKET).upload(key, bytes, { contentType, upsert: false });
      if (error) return { status: "error", message: "Fastighetsfotot kunde inte laddas upp." };
      values.photoUrl = propertyPhotoPath(id, token);
    } else if (values.photoUrl?.startsWith("/")) {
      const { data: current, error } = await createAdminClient().from("Property").select("photoUrl")
        .eq("organizationId", organizationId).eq("id", id).maybeSingle();
      if (error || current?.photoUrl !== values.photoUrl) {
        return { status: "error", message: "Fastighetsfotot har ändrats. Ladda om sidan och försök igen." };
      }
    }
    return await updateRecord({ type: "property", organizationId, userId: user.id, id, values });
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Fastigheten kunde inte uppdateras." };
  }
}

export async function updateUnitAction(_state: AdminFormState, formData: FormData): Promise<AdminFormState> {
  try {
    const user = await requirePermission("units", "update");
    const parsed = unitInput.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { status: "error", message: "Kontrollera de markerade fälten.", fieldErrors: Object.fromEntries(parsed.error.issues.map(issue => [issue.path.join("."), [issue.message]])) };
    const { id, ...values } = parsed.data;
    return await updateRecord({ type: "unit", organizationId: user.organizationId!, userId: user.id, id, values });
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Objektet kunde inte uppdateras." };
  }
}

export async function updateListingAction(_state: AdminFormState, formData: FormData): Promise<AdminFormState> {
  try {
    const user = await requireOperationalPermission("listings", "update");
    const parsed = listingInput.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { status: "error", message: "Kontrollera de markerade fälten.", fieldErrors: Object.fromEntries(parsed.error.issues.map(issue => [issue.path.join("."), [issue.message]])) };
    const { id, ...values } = parsed.data;
    const organizationId = user.organizationId!;
    const scope = propertyScopeForPermission(user, "listings", "update");
    if (!await listingTargetInScope(organizationId, scope, { listingId: id })) {
      return { status: "error", message: "Annonsen hittades inte." };
    }
    return await updateRecord({ type: "listing", organizationId, userId: user.id, id, values });
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Annonsen kunde inte uppdateras." };
  }
}
