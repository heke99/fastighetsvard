"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { readPortalMaintenanceReceipt, type MaintenanceReceipt } from "@/lib/repositories/portal-maintenance-receipt";
import { categories } from "@/lib/portal-maintenance-categories";
import { getCurrentUser } from "@/lib/auth";
import { createMaintenanceRequest } from "@/lib/services/maintenance";
import { listMyRentalUnits } from "@/lib/repositories/portal-records";
import { resolveMaintenanceRentalLocation } from "@/lib/maintenance-location-label";
import { finalizeMaintenanceUploads, prepareMaintenanceUploads } from "@/lib/repositories/maintenance-files";
import { maintenanceUploadFile, MAX_MAINTENANCE_FILES } from "@/lib/maintenance-upload";

export interface MaintenanceFormState {
  status: "idle" | "error" | "saved";
  requestId?: string;
  operationConflict?: boolean;
  receipt?: MaintenanceReceipt;
  retryAttachmentSlots?: number[];
  message?: string;
  fieldErrors?: Record<string, string>;
}

const schema = z.object({
  operationId: z.string().uuid(),
  locationId: z.string().min(1, "Välj var felet finns."),
  subcategory: z.string().trim().optional(),
  category: z.string().trim().min(1, "Välj kategori."),
  room: z.string().optional(),
  title: z.string().trim().min(3, "Ange en rubrik.").max(200),
  description: z.string().trim().min(10, "Beskriv felet med minst 10 tecken."),
  discoveredAt: z.union([z.literal(""), z.string().date()]).optional(),
  contactPhone: z.string().trim().optional(),
  preferredTime: z.string().optional(),
  masterKeyAllowed: z.string().optional(),
  petsInHome: z.string().optional(),
  isEmergency: z.string().optional(),
});

const uploadPreparation = z.object({
  operationId: z.string().uuid(),
  locationId: schema.shape.locationId,
  files: z.array(maintenanceUploadFile).max(MAX_MAINTENANCE_FILES),
});

async function resolveRentalLocation(locationId: string) {
  const units = await listMyRentalUnits();
  return resolveMaintenanceRentalLocation(units, locationId);
}

export async function prepareMaintenanceUploadAction(input: unknown) {
  const user = await getCurrentUser();
  if (!user?.personId || !user.organizationId) redirect("/logga-in");
  const parsed = uploadPreparation.safeParse(input);
  if (!parsed.success) return null;
  const { propertyId } = await resolveRentalLocation(parsed.data.locationId);
  if (!propertyId) return null;

  return prepareMaintenanceUploads({
    organizationId: user.organizationId,
    personId: user.personId,
    operationId: parsed.data.operationId,
  }, parsed.data.files);
}

export async function createMaintenanceAction(
  _prev: MaintenanceFormState,
  formData: FormData
): Promise<MaintenanceFormState> {
  const user = await getCurrentUser();
  if (!user?.personId || !user.organizationId) redirect("/logga-in");

  const claims = formData.getAll("attachmentClaim");
  const failedUploads = Number(formData.get("failedUploads") ?? 0);
  if (claims.some((claim) => typeof claim !== "string" || claim.length > 2000)
    || !Number.isInteger(failedUploads) || failedUploads < 0
    || claims.length + failedUploads > MAX_MAINTENANCE_FILES) {
    return { status: "error", message: "Kontrollera bilagorna." };
  }

  const parsed = schema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[issue.path.join(".")] = issue.message;
    return { status: "error", message: "Kontrollera fälten nedan.", fieldErrors };
  }
  const data = parsed.data;

  if (data.subcategory && (!Object.hasOwn(categories, data.category) || !categories[data.category].includes(data.subcategory))) {
    return { status: "error", message: "Välj en problemtyp som hör till kategorin.", fieldErrors: { category: "Kontrollera problemtypen." } };
  }
  if (data.discoveredAt && data.discoveredAt > new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" }).format(new Date())) {
    return { status: "error", message: "Kontrollera datumet.", fieldErrors: { discoveredAt: "Datumet får inte ligga i framtiden." } };
  }
  const { unitId, propertyId } = await resolveRentalLocation(data.locationId);
  if (!propertyId) {
    return {
      status: "error",
      message: "Välj ett objekt du hyr eller ett gemensamt utrymme i din fastighet.",
      fieldErrors: { locationId: "Ogiltigt objekt eller fastighet." },
    };
  }

  let request: Record<string, any>;
  try {
    request = await createMaintenanceRequest(
      user.organizationId,
      {
        operationId: data.operationId,
        unitId,
        propertyId,
        personId: user.personId,
        category: data.category,
        subcategory: data.subcategory || undefined,
        room: data.room || undefined,
        title: data.title,
        description: data.description,
        discoveredAt: data.discoveredAt ? new Date(data.discoveredAt) : undefined,
        contactPhone: data.contactPhone || undefined,
        preferredTime: data.preferredTime || undefined,
        masterKeyAllowed: Boolean(unitId) && data.masterKeyAllowed === "1",
        petsInHome: Boolean(unitId) && data.petsInHome === "1",
        isEmergency: data.isEmergency === "1",
      },
      user.id
    );
  } catch (e) {
    const operationConflict = e instanceof Error && e.cause === "maintenance_operation_conflict";
    return {
      status: "error", operationConflict,
      ...(operationConflict ? { receipt: await readPortalMaintenanceReceipt(user.organizationId, user.personId, data.operationId) } : {}),
      message: e instanceof Error ? e.message : "Kunde inte skapa felanmälan.",
    };
  }

  let uploaded = 0;
  let uploadedSlots: number[] = [];
  let failed = failedUploads;
  if (typeof request.id !== "string" || !request.id.trim() || request.requestNumber == null) {
    return { status: "error", message: "En sparad kvittens saknas. Försök igen med samma felanmälan." };
  }
  const requestId = request.id;
  if (claims.length > 0) {
    try {
      const result = await finalizeMaintenanceUploads({
        organizationId: user.organizationId,
        personId: user.personId,
        operationId: data.operationId,
        requestId,
        propertyId,
        unitId,
        uploadedByUserId: user.id,
        claims: claims as string[],
      });
      uploaded = result.uploaded;
      uploadedSlots = result.uploadedSlots ?? [];
      failed += result.failed;
    } catch (error) {
      console.error("FaddeBo maintenance attachment upload failed", error);
      failed += claims.length;
    }
  }

  const receipt = `Felanmälan #${request.requestNumber} är registrerad.`;
  const attachmentMessage = failed === 0 ? ""
    : uploaded > 0 ? " Några bilagor kunde inte laddas upp."
    : " Bilagorna kunde inte laddas upp.";
  const stored = await readPortalMaintenanceReceipt(user.organizationId, user.personId, data.operationId, requestId);
  return { status: "saved", requestId, message: receipt + attachmentMessage,
    ...(stored ? { receipt: stored } : {}),
    ...(failed > 0 ? { retryAttachmentSlots: Array.from({ length: claims.length + failedUploads }, (_, index) => index).filter(slot => !uploadedSlots.includes(slot)) } : {}),
  };
}
