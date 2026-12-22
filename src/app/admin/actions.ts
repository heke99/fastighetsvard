"use server";

import { listingFileCount } from "@/lib/listing-upload-labels";
import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { z } from "zod";
import { listingDeadline } from "@/lib/listing-deadline";
import { propertyConstructionYear } from "@/lib/property-construction-year";
import { propertyIdentityFields, propertyMetadataFields } from "@/lib/property-fields";
import { requireOperationalPermission, requirePermission, requireStaff, AuthError } from "@/lib/auth";
import { parseApiKeyRestrictions } from "@/lib/api/key-restrictions";
import { invoiceWorkOrderCommand } from "@/lib/repositories/maintenance-operations";
import { parseWorkReport } from "@/lib/work-report";
import { canAssignStaffRole, isValidPermission, propertyScopeForPermission } from "@/lib/permissions";
import { deleteUnitMedia } from "@/lib/repositories/media-operations";
import {
  deleteDraftListing,
  deleteProperty,
  deleteUnit,
  describeBlockers,
} from "@/lib/repositories/deletion-operations";
import {
  assertNoteTargetExists,
  createNote,
  getNoteEntity,
  isNoteEntityType,
  noteResource,
  softDeleteNote,
  NOTE_WRITE_ACTION,
  type NoteEntityType,
} from "@/lib/repositories/notes";
import { getOwnedListingForMedia, uploadListingMedia } from "@/lib/repositories/listing-media";
import {
  listingUploadRequest,
  prepareListingMediaUploads,
  readStagedListingMedia,
} from "@/lib/repositories/listing-media-staging";
import { listingTargetInScope } from "@/lib/repositories/operational-property";
import { ListingStatusUnconfirmedError } from "@/lib/repositories/rental-operations";
import { audit } from "@/lib/audit";
import { getAdminPersonDetail } from "@/lib/repositories/admin-records";
import {
  registerExistingTenant,
  createInvitation,
  parseTenantCsv,
  previewTenantImport,
  runTenantImport,
  continueTenantImport,
  signTenantImportPreview,
  verifyTenantImportPreview,
} from "@/lib/services/tenants";
import { canRunImport } from "@/lib/tenant-import-limits";
import { tenantImportJobCommand } from "@/lib/repositories/tenant-import-records";
import { tenantImportMessage } from "@/lib/tenant-import-progress";
import { changeListingStatus, slugify } from "@/lib/services/listings";
import { changeApplicationStatus, sendOffer } from "@/lib/services/applications";
import { changeContractStatus } from "@/lib/services/contracts";
import { addSharedMaintenanceReply } from "@/lib/repositories/maintenance-comments";
import { parseStockholmDateTime } from "@/lib/stockholm-time";
import { changeMaintenanceStatus, createWorkOrder, changeWorkOrderStatus } from "@/lib/services/maintenance";
import { runSyncJob, resolveReviewItem } from "@/lib/integrations/sync";
import { resumeSyncJob } from "@/lib/repositories/sync-jobs";
import { integrationFailureHelp } from "@/lib/integration-feedback";
import { redeliver } from "@/lib/services/webhooks";
import { generateApiKey, generateToken } from "@/lib/crypto";
import {
  inviteManagedAuthUser,
  deleteManagedAuthUser,
} from "@/lib/supabase/users";
import {
  getStaffRoleForAssignment,
  provisionStaffUser,
} from "@/lib/repositories/staff-operations";
import {
  createApiKeyRecord,
  createCustomRole,
  createIntegrationConnectionRecord,
  createListingRecord,
  createPropertyRecord,
  createUnitRecord,
  provisionSupplier,
  canProvisionSupplierPortal,
  provisionExistingSupplierPortal,
  revokeApiKeyRecord,
  toggleWebhookSubscription,
  webhookSubscriptionState,
} from "@/lib/repositories/admin-operations";
import type {
  ApplicationStatus, ContractStatus, ListingStatus,
  MaintenanceStatus, WorkOrderStatus, UnitType, ListingCategory,
} from "@/lib/database-types";

export interface AdminFormState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string[]>;
  data?: Record<string, unknown>;
}

function errState(e: unknown): AdminFormState {
  if (e instanceof AuthError) return { status: "error", message: e.message };
  if (e instanceof z.ZodError) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of e.issues) {
      const field = typeof issue.path[0] === "string" ? issue.path[0] : undefined;
      if (field) (fieldErrors[field] ??= []).push(issue.message);
    }
    return { status: "error", message: "Kontrollera de markerade fälten och försök igen.", fieldErrors };
  }
  return { status: "error", message: e instanceof Error ? e.message : "Ett fel inträffade." };
}

// ---------------------------------------------------------------------------
// Fastigheter & objekt
// ---------------------------------------------------------------------------

const propertySchema = z.object({
  operationId: z.uuid("Ladda om sidan innan du sparar fastigheten."),
  ...propertyIdentityFields,
  ...propertyMetadataFields,
  designation: z.string().optional(),
  yearBuilt: propertyConstructionYear.optional(),
  publiclyListed: z.literal("1").optional(),
});

export async function createPropertyAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  let creationAttempted = false;
  try {
    const user = await requirePermission("properties", "create");
    const data = propertySchema.parse(Object.fromEntries(formData.entries()));
    creationAttempted = true;
    const property = await createPropertyRecord({
      organizationId: user.organizationId!,
      actorUserId: user.id,
      operationId: data.operationId,
      values: {
        name: data.name,
        designation: data.designation || null,
        address: data.address,
        postalCode: data.postalCode || null,
        city: data.city,
        municipality: data.municipality || null,
        yearBuilt: data.yearBuilt ?? null,
        energyClass: data.energyClass || null,
        emergencyPhone: data.emergencyPhone || null,
        publiclyListed: data.publiclyListed === "1",
      },
    });
    revalidatePath("/admin/fastigheter");
    return { status: "success", message: `Fastigheten ${data.name} skapades.`, data: { propertyId: property.id } };
  } catch (e) {
    return { ...errState(e), ...(creationAttempted ? { data: { retrySameRequest: true } } : {}) };
  }
}

const unitSchema = z.object({
  propertyId: z.string().min(1, "Välj fastighet."),
  unitNumber: z.string().trim().min(1, "Objektsnummer krävs.").max(100, "Ange högst 100 tecken i objektsnumret."),
  apartmentNumber: z.string().optional(),
  type: z.enum(["APARTMENT","STUDENT","SHORT_TERM","COMMERCIAL","OFFICE","RETAIL","WAREHOUSE"]),
  address: z.string().trim().min(1, "Adress krävs."),
  postalCode: z.string().optional(),
  city: z.string().trim().min(1, "Ort krävs."),
  area: z.string().optional(),
  floorLevel: z.string().optional(),
  rooms: z.string().optional(),
  livingArea: z.string().optional(),
  rent: z.string().optional(),
  price: z.string().optional(),
  deposit: z.string().optional(),
  noticePeriodMonths: z.string().regex(/^(?:[0-9]|[12][0-9]|3[0-6])?$/, "Ange uppsägningstiden som ett heltal mellan 0 och 36.").optional(),
  description: z.string().optional(),
});

export async function createUnitAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  try {
    const user = await requirePermission("units", "create");
    const data = unitSchema.parse(Object.fromEntries(formData.entries()));
    const features = (name: string) => formData.get(name) === "1";
    const result = await createUnitRecord({
      organizationId: user.organizationId!,
      actorUserId: user.id,
      propertyId: data.propertyId,
      unitNumber: data.unitNumber,
      values: {
        apartmentNumber: data.apartmentNumber || null,
        type: data.type as UnitType,
        status: "NOT_PUBLISHED",
        address: data.address,
        postalCode: data.postalCode || null,
        city: data.city,
        area: data.area || null,
        floorLevel: data.floorLevel ? parseInt(data.floorLevel, 10) : null,
        rooms: data.rooms ? parseFloat(data.rooms.replace(",", ".")) : null,
        livingArea: data.livingArea ? parseFloat(data.livingArea.replace(",", ".")) : null,
        rent: data.rent ? parseFloat(data.rent.replace(",", ".")) : null,
        price: data.price ? parseFloat(data.price.replace(",", ".")) : null,
        deposit: data.deposit ? parseFloat(data.deposit.replace(",", ".")) : null,
        noticePeriodMonths: data.noticePeriodMonths ? Number(data.noticePeriodMonths) : 3,
        description: data.description || null,
        hasElevator: features("hasElevator"),
        hasBalcony: features("hasBalcony"),
        hasPatio: features("hasPatio"),
        hasStorage: features("hasStorage"),
        hasParking: false,
        furnished: features("furnished"),
        accessible: features("accessible"),
        petsAllowed: features("petsAllowed"),
      },
    });
    if (result.status === "property_not_found") return { status: "error", message: "Fastigheten hittades inte." };
    if (result.status === "unit_exists") return { status: "error", message: `Objektsnummer ${data.unitNumber} finns redan på den valda fastigheten.` };
    revalidatePath("/admin/objekt");
    return { status: "success", message: `Objekt ${data.unitNumber} skapades.` };
  } catch (e) {
    return errState(e);
  }
}

// ---------------------------------------------------------------------------
// Annonser
// ---------------------------------------------------------------------------

const optionalListingAmount = (label: string, max: number) =>
  z.string().trim().optional().refine((input) => {
    if (!input) return true;
    const normalized = input.replace(",", ".");
    const amount = Number(normalized);
    return /^\d+(?:\.\d{1,2})?$/.test(normalized) && amount > 0 && amount <= max;
  }, `${label} måste vara ett positivt belopp med högst två decimaler.`);

const listingSchema = z.object({
  operationId: z.string().uuid("Skapandeförsöket saknar en giltig nyckel. Ladda om sidan."),
  unitId: z.string().min(1, "Välj objekt.").max(128),
  title: z.string().trim().min(3, "Rubrik krävs.").max(300),
  description: z.string().trim().min(10, "Beskrivning krävs.").max(10000),
  category: z.enum(["RENTAL", "COMMERCIAL"]),
  rent: optionalListingAmount("Hyran", 9_999_999_999.99),
  price: optionalListingAmount("Priset", 999_999_999_999.99),
  moveInDate: z.union([z.literal(""), z.string().date()]).optional(),
  applicationDeadline: z.union([z.literal(""), z.string().date()]).optional(),
  contactName: z.string().trim().max(200).optional(),
  contactEmail: z.union([z.literal(""), z.string().trim().max(200).email()]).optional(),
  contactPhone: z.string().trim().max(40).optional(),
  featured: z.string().optional(),
});

export async function prepareListingMediaAction(input: unknown) {
  try {
    const parsed = listingUploadRequest.safeParse(input);
    if (!parsed.success) return { error: "Välj högst 12 bilder i JPG, PNG, WebP eller AVIF, högst 15 MB per fil." };
    const { listingId, unitId, files } = parsed.data;
    const action = listingId ? "update" : "create";
    const user = await requireOperationalPermission("listings", action);
    const organizationId = user.organizationId!;
    const scope = propertyScopeForPermission(user, "listings", action);
    if (!await listingTargetInScope(organizationId, scope, { unitId, listingId })) {
      return { error: listingId ? "Annonsen hittades inte." : "Objektet hittades inte." };
    }
    return { uploads: await prepareListingMediaUploads({ organizationId, userId: user.id, unitId, listingId }, files) };
  } catch (error) {
    return { error: errState(error).message ?? "Bilduppladdningen kunde inte förberedas." };
  }
}

export async function createListingAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  let creationAttempted = false;
  try {
    const user = await requireOperationalPermission("listings", "create");
    const parsed = listingSchema.safeParse(Object.fromEntries(formData.entries()));
    if (!parsed.success) return { status: "error", message: parsed.error.issues[0].message };
    const data = parsed.data;
    const scope = propertyScopeForPermission(user, "listings", "create");
    if (!await listingTargetInScope(user.organizationId!, scope, { unitId: data.unitId })) {
      return { status: "error", message: "Objektet hittades inte." };
    }
    const media = readStagedListingMedia(formData, {
      organizationId: user.organizationId!, userId: user.id, unitId: data.unitId,
    });
    const baseSlug = slugify(data.title);
    creationAttempted = true;
    const result = await createListingRecord({
      organizationId: user.organizationId!,
      actorUserId: user.id,
      operationId: data.operationId,
      unitId: data.unitId,
      baseSlug,
      values: {
        title: data.title,
        description: data.description,
        category: data.category as ListingCategory,
        rent: data.rent ? parseFloat(data.rent.replace(",", ".")) : undefined,
        price: data.price ? parseFloat(data.price.replace(",", ".")) : undefined,
        moveInDate: data.moveInDate ? new Date(data.moveInDate).toISOString() : undefined,
        applicationDeadline: data.applicationDeadline ? listingDeadline(data.applicationDeadline) : null,
        contactName: data.contactName || null,
        contactEmail: data.contactEmail || null,
        contactPhone: data.contactPhone || null,
        featured: data.featured === "1",
        seoTitle: data.title,
        seoDescription: data.description.slice(0, 160),
      },
    });
    if (result.status === "unit_not_found") return { status: "error", message: "Objektet hittades inte." };
    if (result.status === "unit_not_publishable") return { status: "error", message: "Objekttypen kan inte annonseras i den publika katalogen." };
    const listing = result.listing;
    let mediaResult: Awaited<ReturnType<typeof uploadListingMedia>> = { uploaded: 0, failed: [], uploadedIds: [], failedIds: [] };
    try {
      mediaResult = await uploadListingMedia({
        organizationId: user.organizationId!,
        unitId: data.unitId,
        media,
      });
    } catch (error) {
      console.error("FaddeBo listing media upload failed after listing creation", error);
      mediaResult = { uploaded: 0, failed: media.map((file) => file.name), uploadedIds: [], failedIds: media.map(file => file.id) };
    }
    revalidatePath("/admin/annonser");
    revalidatePath(`/annons/${listing.slug}`);
    const mediaMessage =
      mediaResult.failed.length > 0
        ? ` ${listingFileCount(mediaResult.uploaded)} sparades, men ${mediaResult.failed.length} kunde inte laddas upp.`
        : mediaResult.uploaded > 0
          ? ` ${listingFileCount(mediaResult.uploaded)} laddades upp.`
          : "";
    return {
      status: "success",
      message: `Annonsen skapades (utkast). Publicera den när den är klar.${mediaMessage}`,
      data: { listingId: listing.id, failedFiles: mediaResult.failed, uploadedIds: mediaResult.uploadedIds, failedIds: mediaResult.failedIds, invalidImageIds: mediaResult.invalidImageIds, duplicateMediaIds: mediaResult.duplicateMediaIds },
    };
  } catch (e) {
    return { ...errState(e), ...(creationAttempted ? { data: { retrySameRequest: true } } : {}) };
  }
}


export async function uploadListingMediaAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  try {
    const user = await requireOperationalPermission("listings", "update");
    const listingId = String(formData.get("listingId") ?? "");
    const unitId = String(formData.get("unitId") ?? "");
    if (!listingId || !unitId) return { status: "error", message: "Annons eller objekt saknas." };

    const scope = propertyScopeForPermission(user, "listings", "update");
    if (!await listingTargetInScope(user.organizationId!, scope, { listingId, unitId })) {
      return { status: "error", message: "Annonsen hittades inte." };
    }
    const listing = await getOwnedListingForMedia({
      organizationId: user.organizationId!,
      listingId,
      unitId,
    });
    if (!listing) return { status: "error", message: "Annonsen hittades inte." };

    const media = readStagedListingMedia(formData, {
      organizationId: user.organizationId!, userId: user.id, listingId, unitId,
    });
    if (media.length === 0) return { status: "error", message: "Välj minst en bild eller planritning." };

    const result = await uploadListingMedia({
      organizationId: user.organizationId!,
      unitId,
      media,
    });
    try {
      await audit({
        organizationId: user.organizationId,
        userId: user.id,
        action: "listing_media_upload",
        entityType: "listing",
        entityId: listingId,
        after: { uploaded: result.uploaded, failed: result.failed },
      });
    } catch (auditError) {
      console.error("FaddeBo listing media audit failed after upload", auditError);
    }
    revalidatePath("/admin/annonser");
    revalidatePath(`/annons/${listing.slug}`);
    const data = { uploadedIds: result.uploadedIds, failedIds: result.failedIds, invalidImageIds: result.invalidImageIds, duplicateMediaIds: result.duplicateMediaIds };
    if (result.uploaded === 0) return { status: "error", message: "Ingen fil kunde laddas upp.", data };
    return {
      status: "success",
      message: result.failed.length > 0
        ? `${listingFileCount(result.uploaded)} laddades upp. ${listingFileCount(result.failed.length)} misslyckades.`
        : `${listingFileCount(result.uploaded)} laddades upp och visas på objektets annonser.`,
      data,
    };
  } catch (e) {
    return errState(e);
  }
}

export async function changeListingStatusAction(
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  try {
    const user = await requireOperationalPermission("listings", "update");
    const listingId = String(formData.get("listingId"));
    const expectedStatus = String(formData.get("expectedStatus")) as ListingStatus;
    const toStatus = String(formData.get("toStatus")) as ListingStatus;
    const expectedUpdatedAt = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z?$/).safeParse(formData.get("expectedUpdatedAt"));
    const operationId = z.uuid().safeParse(formData.get("operationId"));
    if (!expectedUpdatedAt.success || !operationId.success) return { status: "error", message: "Ladda om sidan innan du ändrar annonsstatus." };
    const mediaRevision = toStatus === "PUBLISHED" ? z.string().regex(/^[a-f0-9]{64}$/).safeParse(formData.get("expectedMediaRevision")) : undefined;
    if (mediaRevision && !mediaRevision.success) return { status: "error", message: "Ladda om sidan och granska bilderna innan du publicerar." };
    const listing = await changeListingStatus(user.organizationId!, listingId, toStatus, expectedStatus, expectedUpdatedAt.data, operationId.data, mediaRevision?.data);
    try {
      revalidatePath("/admin/annonser");
      revalidatePath(`/admin/annonser/${listingId}/forhandsvisning`);
      revalidatePath(`/annons/${listing.slug}`);
    } catch {
      throw new ListingStatusUnconfirmedError();
    }
    return { status: "success", message: "Annonsens statusändring har bekräftats." };
  } catch (error) {
    if (error instanceof ListingStatusUnconfirmedError || (error instanceof AuthError && error.code === "unauthenticated")) {
      return { status: "error", message: error.message, data: { retrySameRequest: true } };
    }
    return errState(error);
  }
}

// ---------------------------------------------------------------------------
// Media: borttagning och omslagsbild
// ---------------------------------------------------------------------------

export async function deleteListingMediaAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  try {
    await requireOperationalPermission("listings", "update");
    const mediaId = String(formData.get("mediaId") ?? "");
    if (formData.get("confirmMediaRemoval") !== "1") return { status: "error", message: "Bekräfta att filen ska tas bort från alla objektets annonser." };
    if (!mediaId) return { status: "error", message: "Bilden saknas." };

    const expectedIds = z.array(z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)).max(1000)
      .safeParse(JSON.parse(String(formData.get("expectedIds") ?? "null")));
    if (!expectedIds.success || !expectedIds.data.includes(mediaId) || !await deleteUnitMedia(mediaId, expectedIds.data)) {
      return { status: "error", message: "Bildlistan har ändrats eller bilden saknas. Ladda om och kontrollera omslaget innan du bekräftar igen." };
    }
    revalidatePath("/admin/annonser");
    revalidatePath("/admin/objekt");
    return { status: "success", message: "Bilden togs bort." };
  } catch (e) {
    return errState(e);
  }
}

// ---------------------------------------------------------------------------
// Radering av annons, objekt och fastighet
// ---------------------------------------------------------------------------

export async function deleteListingAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  try {
    const user = await requireOperationalPermission("listings", "delete");
    const listingId = String(formData.get("listingId") ?? "");
    if (!listingId) return { status: "error", message: "Annonsen saknas." };

    const scope = propertyScopeForPermission(user, "listings", "delete");
    if (!await listingTargetInScope(user.organizationId!, scope, { listingId })) {
      return { status: "error", message: "Annonsen hittades inte." };
    }
    const result = await deleteDraftListing({ organizationId: user.organizationId!, listingId });
    if (result.notFound) return { status: "error", message: "Annonsen hittades inte." };
    if (!result.deleted) {
      return {
        status: "error",
        message: `Annonsen kan inte raderas eftersom den har ${describeBlockers(result.blockers)}. Avpublicera den i stället.`,
      };
    }

    await audit({
      organizationId: user.organizationId,
      userId: user.id,
      action: "delete",
      entityType: "listing",
      entityId: listingId,
    });
    revalidatePath("/admin/annonser");
  } catch (e) {
    return errState(e);
  }
  redirect("/admin/annonser?raderad=1", RedirectType.replace);
}

export async function deleteUnitAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  try {
    const user = await requirePermission("units", "delete");
    const unitId = String(formData.get("unitId") ?? "");
    if (!unitId) return { status: "error", message: "Objektet saknas." };

    const result = await deleteUnit({ organizationId: user.organizationId!, unitId });
    if (result.notFound) return { status: "error", message: "Objektet hittades inte." };
    if (!result.deleted) {
      return {
        status: "error",
        message: `Objektet kan inte raderas eftersom det har ${describeBlockers(result.blockers)}. Historiken måste bevaras.`,
      };
    }

    await audit({
      organizationId: user.organizationId,
      userId: user.id,
      action: "delete",
      entityType: "unit",
      entityId: unitId,
    });
    revalidatePath("/admin/objekt");
    revalidatePath("/admin/fastigheter");
  } catch (e) {
    return errState(e);
  }
  redirect("/admin/objekt?raderad=1", RedirectType.replace);
}

export async function deletePropertyAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  try {
    const user = await requirePermission("properties", "delete");
    const propertyId = String(formData.get("propertyId") ?? "");
    if (!propertyId) return { status: "error", message: "Fastigheten saknas." };

    const result = await deleteProperty({ organizationId: user.organizationId!, propertyId });
    if (result.notFound) return { status: "error", message: "Fastigheten hittades inte." };
    if (!result.deleted) {
      return {
        status: "error",
        message: `Fastigheten kan inte raderas eftersom den har ${describeBlockers(result.blockers)}. Ta bort eller flytta dem först.`,
      };
    }

    await audit({
      organizationId: user.organizationId,
      userId: user.id,
      action: "delete",
      entityType: "property",
      entityId: propertyId,
    });
    revalidatePath("/admin/fastigheter");
  } catch (e) {
    return errState(e);
  }
  redirect("/admin/fastigheter?raderad=1", RedirectType.replace);
}

// ---------------------------------------------------------------------------
// Interna anteckningar
// ---------------------------------------------------------------------------

const noteSchema = z.object({
  entityType: z.string().refine(isNoteEntityType, "Okänd objektstyp."),
  entityId: z.string().min(1, "Objektet saknas."),
  body: z.string().trim().min(1, "Skriv en anteckning.").max(8000, "Anteckningen är för lång."),
});

export async function createNoteAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  try {
    const input = noteSchema.parse({
      entityType: String(formData.get("entityType") ?? ""),
      entityId: String(formData.get("entityId") ?? ""),
      body: String(formData.get("body") ?? ""),
    });
    const entityType = input.entityType as NoteEntityType;
    const user = await requirePermission(noteResource(entityType), NOTE_WRITE_ACTION);

    await assertNoteTargetExists({
      organizationId: user.organizationId!,
      entityType,
      entityId: input.entityId,
    });
    const note = await createNote({
      organizationId: user.organizationId!,
      entityType,
      entityId: input.entityId,
      body: input.body,
      authorUserId: user.id,
    });

    await audit({
      organizationId: user.organizationId,
      userId: user.id,
      action: "create",
      entityType: "note",
      entityId: note.id,
      after: { entityType, entityId: input.entityId },
    });
    revalidatePath("/admin", "layout");
    return { status: "success", message: "Anteckningen sparades." };
  } catch (e) {
    return errState(e);
  }
}

export async function deleteNoteAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  try {
    const noteId = String(formData.get("noteId") ?? "");
    if (!noteId) return { status: "error", message: "Anteckningen saknas." };

    // Behörigheten avgörs av anteckningens egen entitetstyp, inte av vad
    // formuläret påstår.
    const staff = await requireStaff();
    const existing = await getNoteEntity({ organizationId: staff.organizationId!, noteId });
    if (!existing) return { status: "error", message: "Anteckningen hittades inte." };

    const user = await requirePermission(noteResource(existing.entityType), NOTE_WRITE_ACTION);
    const removed = await softDeleteNote({ organizationId: user.organizationId!, noteId });
    if (!removed) return { status: "error", message: "Anteckningen hittades inte." };

    await audit({
      organizationId: user.organizationId,
      userId: user.id,
      action: "delete",
      entityType: "note",
      entityId: noteId,
      before: { entityType: removed.entityType, entityId: removed.entityId },
    });
    revalidatePath("/admin", "layout");
    return { status: "success", message: "Anteckningen togs bort." };
  } catch (e) {
    return errState(e);
  }
}

// ---------------------------------------------------------------------------
// Befintlig hyresgäst
// ---------------------------------------------------------------------------

const existingTenantSchema = z.object({
  firstName: z.string().min(1, "Förnamn krävs."),
  lastName: z.string().min(1, "Efternamn krävs."),
  email: z.string().trim().toLowerCase().email("Ogiltig e-post.").optional().or(z.literal("")),
  phone: z.string().optional(),
  personalNumber: z.string().optional(),
  unitId: z.string().min(1, "Välj objekt."),
  contractNumber: z.string().optional(),
  contractStartDate: z.string().min(1, "Startdatum krävs."),
  contractEndDate: z.string().optional(),
  rent: z.string().min(1, "Hyra krävs."),
  deposit: z.string().optional(),
  noticePeriodMonths: z.string().regex(/^(?:[0-9]|[12][0-9]|3[0-6])?$/, "Ange uppsägningstiden som ett heltal mellan 0 och 36.").optional(),
  invoiceReference: z.string().optional(),
  externalSystem: z.string().optional(),
  externalCustomerId: z.string().optional(),
  externalContractId: z.string().optional(),
  sendInvitation: z.string().optional(),
});

export async function registerExistingTenantAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  try {
    const user = await requirePermission("contracts", "create");
    const data = existingTenantSchema.parse(Object.fromEntries(formData.entries()));
    if ((data.externalCustomerId?.trim() || data.externalContractId?.trim()) && !data.externalSystem?.trim()) {
      return { status: "error", message: "Välj externt system för kund-ID eller avtalsnummer." };
    }
    const rent = parseFloat(data.rent.replace(",", "."));
    if (!isFinite(rent) || rent <= 0) return { status: "error", message: "Ogiltig hyra." };

    const result = await registerExistingTenant(
      user.organizationId!,
      {
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email || undefined,
        phone: data.phone || undefined,
        personalNumber: data.personalNumber || undefined,
        unitId: data.unitId,
        contractNumber: data.contractNumber || undefined,
        contractStartDate: new Date(data.contractStartDate),
        contractEndDate: data.contractEndDate ? new Date(data.contractEndDate) : undefined,
        rent,
        deposit: data.deposit ? parseFloat(data.deposit.replace(",", ".")) : undefined,
        noticePeriodMonths: data.noticePeriodMonths ? Number(data.noticePeriodMonths) : undefined,
        invoiceReference: data.invoiceReference || undefined,
        externalSystem: data.externalSystem || undefined,
        externalCustomerId: data.externalCustomerId || undefined,
        externalContractId: data.externalContractId || undefined,
      },
      user.id
    );

    let invitationInfo = " Ingen inbjudan begärdes.";
    if (data.sendInvitation === "1") {
      if (result.hasAccount) {
        invitationInfo = " Inbjudan skickades inte eftersom personen redan har ett konto.";
      } else if (!result.person.email) {
        invitationInfo = " Inbjudan skickades inte. Personen saknar e-postadress. Bekräfta adressen på personkortet innan du bjuder in.";
      } else if (!data.email || result.person.email.trim().toLowerCase() !== data.email) {
        invitationInfo = " Inbjudan skickades inte. Kontrollera e-postadressen på personkortet.";
      } else {
        try {
          await createInvitation(user.organizationId!, result.person.id, user.id, undefined, data.email);
          invitationInfo = " Inbjudan har lämnats till e-posttjänsten.";
        } catch {
          invitationInfo = " Utskicket av inbjudan kunde inte bekräftas. Kontrollera utskicket på personkortet. Registrera inte avtalet igen.";
        }
      }
    }

    revalidatePath("/admin/hyresgaster");
    return {
      status: "success",
      data: { registeredTenantId: result.person.id },
      message: `Avtal ${result.contract.contractNumber} registrerat för ${result.person.firstName} ${result.person.lastName}${result.personCreated ? " (ny person)" : " (befintlig person matchades)"}.${invitationInfo}`,
    };
  } catch (e) {
    return errState(e);
  }
}

export async function sendInvitationFormAction(_previous: AdminFormState, formData: FormData): Promise<AdminFormState> {
  try {
    const user = await requirePermission("persons", "update");
    const personId = z.string().min(1).max(128).parse(formData.get("personId"));
    const detail = await getAdminPersonDetail(personId);
    if (!detail?.person?.email) return { status: "error", message: "Personen kan inte bjudas in eller saknar e-postadress." };
    let linkStatus;
    try {
      const operationId = z.uuid().optional().parse(formData.get("operationId") ?? undefined);
      linkStatus = await createInvitation(user.organizationId!, personId, user.id, operationId, detail.person.email);
    } catch {
      return { status: "error", message: "Utskicket kunde inte bekräftas. Försök igen med samma utskick eller kontakta support om det inte går att slutföra." };
    }
    revalidatePath("/admin/hyresgaster");
    return { status: "success", message: `E-postleverantören har accepterat inbjudan. ${linkStatus}`, data: { nextOperationId: randomUUID() } };
  } catch(error) { return errState(error); }
}
export async function sendInvitationAction(formData: FormData): Promise<void> {
  const result=await sendInvitationFormAction({status:"idle"},formData);
  if(result.status!=="success") throw new Error(result.message ?? "Inbjudan kunde inte skickas.");
}

export async function previewImportAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  try {
    const user = await requirePermission("imports", "create");
    const csv = String(formData.get("csv") ?? "");
    if (!csv.trim()) return { status: "error", message: "Klistra in CSV-innehåll." };
    const { rows, errors } = parseTenantCsv(csv);
    if (errors.length) return { status: "error", message: errors.join(" ") };
    const results = await previewTenantImport(user.organizationId!, rows, user.id);
    const decisions = JSON.stringify(results.map(row => row.status === "created" ? row.decision : row.status));
    if (results.length !== rows.length || results.some((row,index) => row.row !== index+1 ||
        (row.status === "created" && !/^[0-9a-f]{64}$/.test(row.decision ?? "")))) {
      return { status: "error", message: "Matchningsbeslut saknas. Kontrollera databasversionen och granska igen." };
    }
    return {
      status: "success",
      message: `Förhandsgranskning klar: ${results.length} rader.`,
      data: { results, csv, decisions, previewProof: canRunImport(results) ? signTenantImportPreview(user.organizationId!, user.id, csv, decisions) : "" },
    };
  } catch (e) {
    return errState(e);
  }
}

export async function runImportAction(
  previous: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  const previewProof = String(formData.get("previewProof") ?? "");
  try {
    const user = await requirePermission("imports", "create");
    const jobId = String(formData.get("jobId") ?? "");
    let result;
    if (jobId) {
      const command = z.enum(["batch","pause","resume","stop","delete_source"]).parse(formData.get("command") ?? "batch");
      const expectedOffset = z.coerce.number().int().min(0).max(2000).parse(formData.get("expectedOffset") ?? -1);
      if (command !== "batch") {
        const pausedAt = command === "resume" ? z.string().min(1).max(64).parse(formData.get("pausedAt")) : undefined;
        const job = await tenantImportJobCommand({ organizationId: user.organizationId!, actorUserId: user.id, jobId, command, expectedOffset, pausedAt });
        result = { job, results: job.rowResults };
      } else {
        result = await continueTenantImport(user.organizationId!, user.id, jobId, expectedOffset);
      }
    } else {
      const csv = String(formData.get("csv") ?? "");
      const decisions = String(formData.get("decisions") ?? "");
      if (!decisions || !verifyTenantImportPreview(previewProof, user.organizationId!, user.id, csv, decisions)) {
        return { status: "error", message: "Förhandsgranskningen gäller inte längre. Förhandsgranska innehållet igen.", data: { previewProof } };
      }
      const { rows, errors } = parseTenantCsv(csv);
      if (errors.length) return { status: "error", message: errors.join(" "), data: { previewProof } };
      result = await runTenantImport(user.organizationId!, rows, user.id, "import.csv", csv, JSON.parse(decisions));
    }
    if (result.job.complete) revalidatePath("/admin/hyresgaster");
    return {
      status: "success", message: tenantImportMessage(result.job),
      data: { results: result.results, job: result.job, previewProof, previouslyCompleted: "previouslyCompleted" in result && result.previouslyCompleted === true },
    };
  } catch (e) {
    return { ...errState(e), data: { ...previous.data, previewProof } };
  }
}

// ---------------------------------------------------------------------------
// Ansökningar & erbjudanden
// ---------------------------------------------------------------------------

export async function changeApplicationStatusAction(formData: FormData): Promise<void> {
  const user = await requireOperationalPermission("applications", "update");
  const applicationId = String(formData.get("applicationId"));
  const expectedStatus = String(formData.get("expectedStatus")) as ApplicationStatus;
  const toStatus = String(formData.get("toStatus")) as ApplicationStatus;
  await changeApplicationStatus(user.organizationId!, applicationId, toStatus, {
    expectedStatus,
    comment: toStatus === "NEEDS_SUPPLEMENT" ? String(formData.get("supplementRequest") ?? "").trim() : undefined,
  });
  revalidatePath("/admin/ansokningar");
    revalidatePath(`/admin/ansokningar/${encodeURIComponent(applicationId)}`);
}

export async function sendOfferAction(_previous: AdminFormState, formData: FormData): Promise<AdminFormState> {
  const user = await requireOperationalPermission("offers", "create");
  const applicationId = String(formData.get("applicationId") ?? "");
  try {
    const applicationVersion = z.coerce.number().int().positive().max(2147483647).safeParse(formData.get("applicationVersion"));
    const rent = z.string().regex(/^\d{1,10}(?:\.\d{1,2})?$/).safeParse(formData.get("reviewedRent"));
    const startsAt = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?$/).safeParse(formData.get("reviewedStartsAt"));
    const deposit = z.union([z.literal(""), z.string().regex(/^\d{1,10}(?:\.\d{1,2})?$/)]).safeParse(formData.get("reviewedDeposit"));
    const notice = z.union([z.literal(""), z.string().regex(/^\d{1,9}$/)]).safeParse(formData.get("reviewedNotice"));
    if (!applicationVersion.success || !rent.success || !startsAt.success || !deposit.success || !notice.success) {
      return { status: "error", message: "Ladda om ansökan och granska alla erbjudandevillkor igen." };
    }
    await sendOffer(user.organizationId!, applicationId, {
      actorUserId: user.id,
      expectedApplicationVersion: applicationVersion.data,
      reviewedTerms: { rent: rent.data, startsAt: startsAt.data, deposit: deposit.data || null, noticePeriodMonths: notice.data ? Number(notice.data) : null },
    });
    revalidatePath("/admin/ansokningar");
    revalidatePath(`/admin/ansokningar/${encodeURIComponent(applicationId)}`);
    revalidatePath("/mina-sidor/ansokningar");
    return { status: "success", message: "Erbjudandet har skickats." };
  } catch (error) {
    return { status: "error", message: error instanceof Error ? error.message : "Erbjudandet kunde inte skickas." };
  }
}

// ---------------------------------------------------------------------------
// Avtal
// ---------------------------------------------------------------------------

export async function changeContractStatusAction(formData: FormData): Promise<void> {
  const user = await requirePermission("contracts", "update");
  const contractId = String(formData.get("contractId"));
  const expectedStatus = String(formData.get("expectedStatus")) as ContractStatus;
  const toStatus = String(formData.get("toStatus")) as ContractStatus;
  await changeContractStatus(user.organizationId!, contractId, toStatus, {
    expectedStatus,
    idempotencyKey: String(formData.get("idempotencyKey") || "") || undefined,
  });
  revalidatePath("/admin/avtal");
}

// ---------------------------------------------------------------------------
// Felanmälan & arbetsorder
// ---------------------------------------------------------------------------

export async function changeMaintenanceStatusAction(formData: FormData): Promise<void> {
  await requireStaff();
  const user = await requirePermission("maintenance", "update");
  const requestId = String(formData.get("requestId"));
  const toStatus = String(formData.get("toStatus")) as MaintenanceStatus;
  await changeMaintenanceStatus(user.organizationId!, requestId, toStatus, {
    actorUserId: user.id,
  });
  revalidatePath("/admin/felanmalan");
}

export async function replyToMaintenanceAction(
  _previous: AdminFormState,
  form: FormData,
): Promise<AdminFormState> {
  try {
    await requireStaff();
    const user = await requirePermission("maintenance", "update");
    const { requestId, body, operationId } = z.object({
      operationId: z.string().uuid(),
      requestId: z.string().min(1).max(100),
      body: z.string().trim().min(1, "Skriv ett meddelande.").max(4000),
    }).parse(Object.fromEntries(form));
    await addSharedMaintenanceReply({
      organizationId: user.organizationId!,
      actorUserId: user.id,
      requestId,
      authorName: "Förvaltningen",
      body, operationId,
    });
    revalidatePath("/admin/felanmalan");
    revalidatePath(`/mina-sidor/felanmalan/${encodeURIComponent(requestId)}`);
    revalidatePath("/mina-sidor/meddelanden");
    return { status: "success", message: "Meddelandet skickades.", data: { nextOperationId: randomUUID() } };
  } catch (error) {
    return { ...errState(error), data: _previous.data };
  }
}

const workOrderSchema = z.object({
  requestId: z.string().optional(),
  supplierId: z.string().optional(),
  title: z.string().min(3, "Rubrik krävs."),
  description: z.string().min(3, "Beskrivning krävs."),
  priority: z.string().optional(),
  accessInfo: z.string().optional(),
  scheduledAt: z.string().optional(),
  operationId: z.string().uuid().optional(),
});

export async function createWorkOrderAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  try {
    await requireStaff();
    const user = await requirePermission("workorders", "create");
    const data = workOrderSchema.parse(Object.fromEntries(formData.entries()));
    if (data.requestId && !data.operationId) return { status: "error", message: "Skapandeförsöket saknar en giltig nyckel. Ladda om sidan." };
    const workOrder = await createWorkOrder(
      user.organizationId!,
      {
        operationId: data.operationId,
        requestId: data.requestId || undefined,
        supplierId: data.supplierId || undefined,
        title: data.title,
        description: data.description,
        priority: (data.priority as "LOW" | "NORMAL" | "HIGH" | "URGENT") || undefined,
        accessInfo: data.accessInfo || undefined,
        scheduledAt: parseStockholmDateTime(data.scheduledAt ?? null),
      },
      user.id
    );
    revalidatePath("/admin/arbetsorder");
    revalidatePath("/admin/felanmalan");
    return { status: "success", message: `Arbetsorder #${workOrder.orderNumber} skapad.`, data: { nextOperationId: randomUUID() } };
  } catch (e) {
    return errState(e);
  }
}

export async function changeWorkOrderStatusAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  try {
    await requireStaff();
    const user = await requirePermission("workorders", "update");
    const workOrderId = String(formData.get("workOrderId"));
    const toStatus = String(formData.get("toStatus")) as WorkOrderStatus;
    if (toStatus === "INVOICED") {
      const expected = z.enum(["APPROVED", "INVOICED"]).parse(formData.get("expectedStatus"));
      await invoiceWorkOrderCommand(workOrderId, expected, String(formData.get("invoiceReference") ?? ""));
    } else {
      await changeWorkOrderStatus(user.organizationId!, workOrderId, toStatus, {
        actorUserId: user.id,
        expectedReviewVersion: Number(formData.get("expectedReviewVersion")) || undefined,
        expectedScheduledAt: String(formData.get("expectedScheduledAt") ?? "") || undefined,
        expectedStatus: (String(formData.get("expectedStatus") ?? "") || undefined) as WorkOrderStatus | undefined,
        offeredSupplierId: String(formData.get("offeredSupplierId") || "") || undefined,
        ...(toStatus === "DONE" ? { ...parseWorkReport(formData), replaceReport: formData.get("confirmReport") === "yes" } : {}),
        scheduledAt: parseStockholmDateTime(formData.get("scheduledAt")),
      });
    }
    revalidatePath("/admin/arbetsorder");
    revalidatePath("/admin/felanmalan");
    revalidatePath("/mina-sidor/felanmalan", "layout");
    revalidatePath("/entreprenor");
    return { status: "success", message: "Arbetsordern uppdaterades." };
  } catch (error) {
    return errState(error);
  }
}

const supplierSchema = z.object({
  name: z.string().min(1, "Namn krävs."),
  orgNumber: z.string().optional(),
  email: z.string().email("Ogiltig e-post.").optional().or(z.literal("")),
  phone: z.string().optional(),
  specialty: z.string().optional(),
  contractorEmail: z.string().email("Ogiltig e-post.").optional().or(z.literal("")),
});

export async function createSupplierAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  try {
    const user = await requirePermission("suppliers", "create");
    const data = supplierSchema.parse(Object.fromEntries(formData.entries()));
    let extra = "";
    let authUserId: string | undefined;
    if (data.contractorEmail) {
      const authUser = await inviteManagedAuthUser({
        email: data.contractorEmail,
        roleName: "Entreprenör",
        claimMode: "contractor_invitation",
      });
      authUserId = authUser.id;
    }
    let supplier;
    try {
      supplier = await provisionSupplier({
        organizationId: user.organizationId!,
        actorUserId: user.id,
        name: data.name,
        orgNumber: data.orgNumber || undefined,
        email: data.email || undefined,
        phone: data.phone || undefined,
        specialty: data.specialty || undefined,
        authUserId,
        contractorEmail: data.contractorEmail || undefined,
      });
    } catch (error) {
      if (authUserId) await deleteManagedAuthUser(authUserId);
      throw error;
    }
    if (data.contractorEmail) {
      extra = ` Supabase har skickat ett FaddeBo-formgivet aktiveringsmejl via den konfigurerade SMTP-servern till ${data.contractorEmail}.`;
    }
    revalidatePath("/admin/entreprenorer");
    return { status: "success", message: `Entreprenören ${data.name} skapades.${extra}` };
  } catch (e) {
    return errState(e);
  }
}

export async function addSupplierPortalAccountAction(
  _previous: AdminFormState,
  form: FormData,
): Promise<AdminFormState> {
  try {
    await requireStaff();
    const user = await requirePermission("suppliers", "update");
    const organizationId = user.organizationId!;
    const { supplierId, email } = z.object({
      supplierId: z.string().min(1).max(100),
      email: z.string().trim().toLowerCase().email("Ange en giltig e-postadress."),
    }).parse(Object.fromEntries(form));
    if (!await canProvisionSupplierPortal(organizationId, supplierId)) {
      return { status: "error", message: "Välj en aktiv entreprenör som saknar portalkonto." };
    }
    const authUser = await inviteManagedAuthUser({
      email, roleName: "Entreprenör", claimMode: "contractor_invitation",
    });
    try {
      await provisionExistingSupplierPortal({
        organizationId, actorUserId: user.id, supplierId, email, authUserId: authUser.id,
      });
    } catch (error) {
      await deleteManagedAuthUser(authUser.id);
      throw error;
    }
    revalidatePath("/admin/entreprenorer");
    return { status: "success", message: `En inbjudan till entreprenörsportalen skickades till ${email}.` };
  } catch (error) {
    return errState(error);
  }
}

// ---------------------------------------------------------------------------
// Integrationer & synk
// ---------------------------------------------------------------------------

const connectionSchema = z.object({
  provider: z.literal("mock", "Välj en leverantör som stöds av installationen."),
  name: z.string().trim().min(1, "Namn krävs.").max(200, "Namnet får ha högst 200 tecken."),
});

export async function createConnectionAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  try {
    const user = await requirePermission("integrations", "create");
    const data = connectionSchema.parse(Object.fromEntries(formData.entries()));
    const connection = await createIntegrationConnectionRecord({
      organizationId: user.organizationId!,
      provider: data.provider,
      name: data.name,
      credentialsEncrypted: null,
      webhookSecret: `whsec_${generateToken(24)}`,
    });
    await audit({
      organizationId: user.organizationId,
      userId: user.id,
      action: "create",
      entityType: "integration_connection",
      entityId: connection.id,
      after: { provider: data.provider, name: data.name },
    });
    revalidatePath("/admin/integrationer");
    return {
      status: "success",
      message: "Demokopplingen skapades. Den använder bara registrerade demouppgifter.",
      data: { webhookSecret: connection.webhookSecret },
    };
  } catch (e) {
    return errState(e);
  }
}

export async function runSyncAction(_previous: AdminFormState, formData: FormData): Promise<AdminFormState> {
  try {
    const user = await requirePermission("integrations", "update");
    const { connectionId, jobType } = z.object({ connectionId: z.string().min(1), jobType: z.enum(["customers", "invoices", "payments", "full"]) }).parse(Object.fromEntries(formData));
    const result = await runSyncJob(user.organizationId!, connectionId, jobType, user.id);
    revalidatePath("/admin/integrationer");
    const help = integrationFailureHelp(String(result.status), typeof result.error === "string" ? result.error : null);
    if (help) return { status: "error", message: help };
    if (result.status === "PENDING" || result.status === "RUNNING") return { status: "success",
      message: `${result.alreadyQueued ? "En synkronisering pågår redan för anslutningen." : "Synkroniseringen är sparad i kön."} ${Number(result.itemsProcessed)} av ${Number(result.itemsTotal)} hämtade poster är behandlade. Arbetet fortsätter automatiskt; följ Synkjobb nedan.` };
    return { status: "success", message: `Synkroniseringen är klar. ${Number(result.itemsProcessed)} poster behandlades, ${Number(result.itemsCreated)} skapades och ${Number(result.itemsUpdated)} uppdaterades.` };
  } catch (error) { return error instanceof AuthError || error instanceof z.ZodError ? errState(error) : { status: "error", message: integrationFailureHelp("FAILED", error instanceof Error ? error.message : null) ?? "Synkroniseringen kunde inte startas." }; }
}

export async function resumeIntegrationSyncAction(_previous: AdminFormState, formData: FormData): Promise<AdminFormState> {
  try {
    const user = await requirePermission("integrations", "update");
    const jobId = z.string().min(1).max(200).parse(formData.get("jobId"));
    await resumeSyncJob(user.organizationId!, jobId, user.id);
    revalidatePath("/admin/integrationer");
    return { status: "success", message: "Synkroniseringen återupptas automatiskt från de kvarvarande posterna. Redan sparade resultat bevaras." };
  } catch (error) {
    if (error instanceof AuthError || error instanceof z.ZodError) return errState(error);
    const reason = error instanceof Error ? error.message : "";
    return { status: "error", message: reason.includes("source_changed")
      ? "Anslutningens datakälla har ändrats. Starta en ny synkronisering för att hämta ett aktuellt underlag."
      : reason.includes("recovery_expired")
        ? "Det sparade underlaget för återupptagning har löpt ut efter 30 dagar. Starta en ny synkronisering."
        : reason.includes("already_active")
          ? "En synkronisering pågår redan för anslutningen. Följ det aktuella jobbet nedan."
          : reason.includes("integration_unavailable")
            ? "Anslutningen är inaktiv eller otillgänglig. Kontrollera anslutningen före återupptagning."
            : "Synkjobbet kunde inte återupptas. Uppdatera sidan och kontrollera jobbets aktuella status." };
  }
}

export async function resolveReviewItemAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  try {
    const user = await requirePermission("integrations", "update");
    const reviewItemId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/).parse(formData.get("reviewItemId"));
    const reject = formData.get("reject") === "1";
    const personId = z.union([z.literal(""),z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/)]).parse(String(formData.get("personId") ?? ""));
    if (!reject && personId && formData.get("confirmedPersonId") !== personId) {
      return { status: "error", message: "Bekräfta den valda kundkopplingen." };
    }
    await resolveReviewItem(user.organizationId!, reviewItemId, {
      personId: personId || undefined,
      actorUserId: user.id,
      reject,
      expectedUpdatedAt: z.string().min(1).max(40).parse(formData.get("expectedUpdatedAt")),
      note: z.string().trim().max(500).parse(String(formData.get("note") ?? "")) || undefined,
    });
    revalidatePath("/admin/integrationer");
    return { status: "success", message: reject ? "Posten avvisades." : "Posten kördes om." };
  } catch (e) {
    return errState(e);
  }
}

// ---------------------------------------------------------------------------
// Webhooks & API-nycklar
// ---------------------------------------------------------------------------

export async function redeliverWebhookAction(formData: FormData): Promise<void> {
  const user = await requirePermission("webhooks", "update");
  const deliveryId = String(formData.get("deliveryId"));
  await redeliver(user.organizationId!, deliveryId, user.id);
  revalidatePath("/admin/webhooks");
}

export async function toggleSubscriptionAction(formData: FormData): Promise<void> {
  const user = await requirePermission("webhooks", "update");
  const subscriptionId = String(formData.get("subscriptionId"));
  const desired = formData.get("isActive");
  if (desired !== "true" && desired !== "false") throw new Error("Ogiltig prenumerationsstatus.");
  await toggleWebhookSubscription(user.organizationId!, subscriptionId, desired === "true");
  revalidatePath("/admin/webhooks");
}

export async function redeliverWebhookFormAction(_previous: AdminFormState, formData: FormData): Promise<AdminFormState> {
  try {
    const user = await requirePermission("webhooks", "update");
    const deliveryId = z.string().min(1).max(128).parse(formData.get("deliveryId"));
    const queued = await redeliver(user.organizationId!, deliveryId, user.id);
    revalidatePath("/admin/webhooks");
    return queued ? { status: "success", message: "Leveransen är köad för ett nytt försök. Följ resultatet i leveransloggen." }
      : { status: "error", message: "Leveransen eller prenumerationen har ändrats och kan inte köras om nu. Kontrollera aktuell status i loggen." };
  } catch (error) { return errState(error); }
}

export async function toggleSubscriptionFormAction(_previous: AdminFormState, formData: FormData): Promise<AdminFormState> {
  try {
    const user = await requirePermission("webhooks", "update");
    const data = z.object({ subscriptionId: z.string().min(1).max(128), isActive: z.enum(["true", "false"]) }).parse(Object.fromEntries(formData));
    const desired = data.isActive === "true";
    const before = await webhookSubscriptionState(user.organizationId!, data.subscriptionId);
    if (!before || before.retiredAt) return { status: "error", message: "Prenumerationen är avslutad eller kunde inte hittas." };
    const changed = await toggleWebhookSubscription(user.organizationId!, data.subscriptionId, desired);
    const after = await webhookSubscriptionState(user.organizationId!, data.subscriptionId);
    if (!after || after.retiredAt || after.isActive !== desired) return { status: "error", message: "Prenumerationen har ändrats. Kontrollera dess aktuella status innan du försöker igen." };
    if (changed) await audit({ organizationId: user.organizationId, userId: user.id, action: "update", entityType: "webhook_subscription", entityId: data.subscriptionId, before: { isActive: before.isActive }, after: { isActive: after.isActive } });
    revalidatePath("/admin/webhooks");
    return { status: "success", message: desired ? "Prenumerationen är aktiverad." : "Prenumerationen är avstängd. Inga nya leveranser skickas medan den är avstängd." };
  } catch (error) { return errState(error); }
}

const apiKeySchema = z.object({
  name: z.string().min(1, "Namn krävs."),
  scopes: z.string().min(1, "Ange minst en behörighet."),
  allowedIps: z.string().optional(),
});

export async function createApiKeyAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  try {
    const user = await requirePermission("apikeys", "create");
    const data = apiKeySchema.parse(Object.fromEntries(formData.entries()));
    const { scopes, allowedIps } = parseApiKeyRestrictions(data.scopes, data.allowedIps);
    const { key, prefix, hash } = generateApiKey();
    const apiKey = await createApiKeyRecord({
      organizationId: user.organizationId!,
      name: data.name,
      keyPrefix: prefix,
      keyHash: hash,
      scopes, allowedIps,
    });
    await audit({
      organizationId: user.organizationId,
      userId: user.id,
      action: "create",
      entityType: "api_key",
      entityId: apiKey.id,
      after: { name: data.name, scopes: apiKey.scopes },
    });
    revalidatePath("/admin/api-nycklar");
    return {
      status: "success",
      message: "API-nyckeln skapades. Kopiera den nu – den visas bara en gång:",
      data: { key },
    };
  } catch (e) {
    return errState(e);
  }
}

export async function revokeApiKeyAction(formData: FormData): Promise<void> {
  const user = await requirePermission("apikeys", "delete");
  const apiKeyId = String(formData.get("apiKeyId"));
  const key = await revokeApiKeyRecord(user.organizationId!, apiKeyId);
  if (key) {
    await audit({
      organizationId: user.organizationId,
      userId: user.id,
      action: "api_key_revoked",
      entityType: "api_key",
      entityId: key.id,
    });
  }
  revalidatePath("/admin/api-nycklar");
}

// ---------------------------------------------------------------------------
// Användare & roller
// ---------------------------------------------------------------------------

const staffUserSchema = z.object({
  email: z.string().email("Ogiltig e-post."),
  firstName: z.string().min(1, "Förnamn krävs."),
  lastName: z.string().min(1, "Efternamn krävs."),
  roleId: z.string().min(1, "Välj roll."),
});

export async function createStaffUserAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  try {
    const user = await requirePermission("users", "create");
    const data = staffUserSchema.parse(Object.fromEntries(formData.entries()));
    const email = data.email.toLowerCase();
    const role = await getStaffRoleForAssignment(data.roleId, user.organizationId!);
    if (!canAssignStaffRole(user, role)) {
      return { status: "error", message: "Du får inte tilldela den valda rollen eller behörigheter som du själv saknar." };
    }
    const authUser = await inviteManagedAuthUser({
      email,
      firstName: data.firstName,
      lastName: data.lastName,
      roleName: role.name,
      claimMode: "staff_invitation",
    });
    let provisioned;
    try {
      provisioned = await provisionStaffUser({
        authUserId: authUser.id,
        organizationId: user.organizationId!,
        email,
        firstName: data.firstName,
        lastName: data.lastName,
        roleId: data.roleId,
        actorUserId: user.id,
      });
    } catch (error) {
      await deleteManagedAuthUser(authUser.id);
      throw error;
    }

    const emailStatus =
      "Supabase har skickat ett FaddeBo-formgivet aktiveringsmejl via den konfigurerade SMTP-servern.";
    revalidatePath("/admin/anvandare");
    return {
      status: "success",
      message: `Användaren ${email} skapades med rollen ${provisioned.roleName}. ${emailStatus}`,
    };
  } catch (e) {
    return errState(e);
  }
}

const roleSchema = z.object({
  name: z.string().min(1, "Namn krävs."),
  description: z.string().min(5, "Beskriv vad rollen ansvarar för."),
  permissions: z.string().min(1, "Ange minst en behörighet."),
});

export async function createRoleAction(
  _prev: AdminFormState,
  formData: FormData
): Promise<AdminFormState> {
  try {
    const user = await requirePermission("roles", "create");
    const data = roleSchema.parse(Object.fromEntries(formData.entries()));
    const slug = slugify(data.name);
    const permissions = [...new Set(
      data.permissions.split(",").map((permission) => permission.trim()).filter(Boolean)
    )];
    const invalidPermissions = permissions.filter((permission) => !isValidPermission(permission));
    if (invalidPermissions.length > 0) {
      return {
        status: "error",
        message: `Ogiltiga behörigheter: ${invalidPermissions.join(", ")}.`,
      };
    }
    if (permissions.includes("*") && !user.roleSlugs.includes("superadmin")) {
      return {
        status: "error",
        message: "Endast ägarkontot kan skapa en roll med fullständig åtkomst.",
      };
    }
    const role = await createCustomRole({
      organizationId: user.organizationId!,
      actorUserId: user.id,
      name: data.name,
      slug,
      description: data.description,
      permissions,
    });
    if (!role) return { status: "error", message: "En roll med detta namn finns redan." };
    revalidatePath("/admin/anvandare");
    return { status: "success", message: `Rollen ${data.name} skapades.` };
  } catch (e) {
    return errState(e);
  }
}
