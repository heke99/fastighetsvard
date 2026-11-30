import "server-only";
import type { MaintenanceEmailInput } from "@/lib/email";
import { createAdminClient } from "@/lib/supabase/admin";

export interface MaintenanceNotificationContext {
  id: string;
  requestNumber: string;
  title: string;
  description: string;
  status: string;
  category: string;
  isEmergency: boolean;
  createdAt: string;
  contactPhone: string | null;
  guest?: {name:string;email:string;phone:string;address:string;city:string;apartmentNumber:string|null;commonArea:boolean} | null;
  property: {
    address: string;
    city: string;
  } | null;
  person: {
    id: string;
    firstName: string;
    lastName: string;
    email: string | null;
    phone: string | null;
  } | null;
  unit: {
    id: string;
    unitNumber: string;
    address: string;
    city: string;
  } | null;
}

export async function getMaintenanceNotificationContext(
  organizationId: string,
  requestId: string
): Promise<MaintenanceNotificationContext | null> {
  const admin = createAdminClient();
  const { data: request, error } = await admin
    .from("MaintenanceRequest")
    .select("id,personId,unitId,propertyId,requestNumber,title,description,status,category,isEmergency,createdAt,contactPhone")
    .eq("organizationId", organizationId)
    .eq("id", requestId)
    .maybeSingle();
  if (error) throw new Error(`Felanmälans e-postunderlag kunde inte hämtas (${error.code}).`);
  if (!request) return null;

  const [personResult, unitResult, propertyResult] = await Promise.all([
    request.personId
      ? admin
          .from("Person")
          .select("id,firstName,lastName,email,phone")
          .eq("organizationId", organizationId)
          .eq("id", request.personId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    request.unitId
      ? admin
          .from("Unit")
          .select("id,unitNumber,address,city")
          .eq("organizationId", organizationId)
          .eq("id", request.unitId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    !request.unitId && request.propertyId
      ? admin
          .from("Property")
          .select("address,city")
          .eq("organizationId", organizationId)
          .eq("id", request.propertyId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (personResult.error) throw new Error(`Felanmälans person kunde inte hämtas (${personResult.error.code}).`);
  if (unitResult.error) throw new Error(`Felanmälans objekt kunde inte hämtas (${unitResult.error.code}).`);

  if (propertyResult.error) throw new Error(`Felanmälans fastighet kunde inte hämtas (${propertyResult.error.code}).`);

  const guestResult = request.personId ? {data:null,error:null} : await admin.from("PublicIntake").select("name,email,phone,address,city,apartmentNumber,commonArea").eq("organizationId",organizationId).eq("maintenanceRequestId",requestId).maybeSingle();
  if (guestResult.error) throw new Error("Felanmälans gästkontakt kunde inte hämtas.");
  return {
    ...request,
    guest:guestResult.data,
    property: propertyResult.data,
    person: personResult.data,
    unit: unitResult.data,
  } as MaintenanceNotificationContext;
}

export function toMaintenanceEmailInput(context: NonNullable<Awaited<ReturnType<typeof getMaintenanceNotificationContext>>>): MaintenanceEmailInput {
  return {
    requestId: context.id,
    requestNumber: context.requestNumber,
    title: context.title,
    description: context.description,
    category: context.category,
    status: context.status,
    isEmergency: context.isEmergency,
    reporterName: context.person
      ? `${context.person.firstName} ${context.person.lastName}`.trim()
      : context.guest?.name,
    reporterEmail: context.person?.email ?? context.guest?.email,
    guest: Boolean(context.guest),
    reporterPhone: context.contactPhone?.trim() || context.person?.phone?.trim() || context.guest?.phone?.trim() || undefined,
    location: context.guest && !context.guest.commonArea && !context.unit ? [context.guest.address,context.guest.city,context.guest.apartmentNumber].filter(Boolean).join(" · ") : context.unit
      ? `${context.unit.unitNumber} · ${context.unit.address}, ${context.unit.city}`
      : context.property
        ? `Gemensamt utrymme · ${context.property.address}, ${context.property.city}`
        : context.guest ? [context.guest.address,context.guest.city,context.guest.apartmentNumber].filter(Boolean).join(" · ") : "Plats saknas",
  };
}

export async function listMaintenanceMailStates(organizationId: string, requestIds: string[]) {
  if (!requestIds.length) return [];
  const { data, error } = await createAdminClient().from("OutboxEvent")
    .select("aggregateId,eventType,status")
    .eq("organizationId", organizationId)
    .in("eventType", ["maintenance.mail.internal", "maintenance.mail.receipt"])
    .in("aggregateId", requestIds);
  if (error) throw new Error("Felanmälningarnas aviseringsstatus kunde inte hämtas.");
  return data ?? [];
}
