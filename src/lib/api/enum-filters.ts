import { ApiError } from './auth';

export const UnitStatusValues = ["DRAFT","NOT_PUBLISHED","UPCOMING","PUBLISHED","APPLICATION_OPEN","VIEWING","OFFER_SENT","RESERVED","CONTRACT_SENT","RENTED","FOR_SALE","BIDDING","SOLD","RENOVATING","BLOCKED","NOT_RENTABLE","ARCHIVED"] as const;
export const UnitTypeValues = ["APARTMENT","APARTMENT_SALE","COMMERCIAL","OFFICE","RETAIL","WAREHOUSE","GARAGE","PARKING","STORAGE","STUDENT","SHORT_TERM","LAND","PROPERTY_SALE"] as const;
export const ListingStatusValues = ["DRAFT","SCHEDULED","PUBLISHED","PAUSED","UNPUBLISHED","COMPLETED"] as const;
export const ListingCategoryValues = ["RENTAL","SALE","COMMERCIAL","PARKING"] as const;
export const ApplicationStatusValues = ["DRAFT","SUBMITTED","RECEIVED","UNDER_REVIEW","NEEDS_SUPPLEMENT","QUALIFIED","NOT_QUALIFIED","VIEWING_OFFERED","VIEWING_BOOKED","OFFER_SENT","ACCEPTED","DECLINED","CONTRACT_SENT","CONTRACT_SIGNED","CLOSED","WITHDRAWN"] as const;
export const ContractStatusValues = ["DRAFT","INTERNAL_REVIEW","APPROVED","SENT_FOR_SIGNING","PARTIALLY_SIGNED","SIGNED","ACTIVE","TERMINATED","ENDED","RESCINDED","ARCHIVED"] as const;
export const InvoiceStatusValues = ["DRAFT","SENT","PARTIALLY_PAID","PAID","OVERDUE","REMINDED","COLLECTION","CREDITED","CANCELLED","DISPUTED"] as const;
export const MaintenanceStatusValues = ["RECEIVED","CONFIRMED","ASSESSING","NEEDS_INFO","ASSIGNED","BOOKED","IN_PROGRESS","WAITING_TENANT","WAITING_CONTRACTOR","WAITING_MATERIAL","DONE","QUALITY_CHECK","CLOSED","REJECTED","REOPENED"] as const;

export function enumFilter(value: string | null, allowed: readonly string[], field: string): string | null {
  if (value === null) return null;
  const normalized = value.trim().toUpperCase();
  if (!allowed.includes(normalized)) throw new ApiError(400, "invalid_filter", `Ogiltigt filter: ${field}.`);
  return normalized;
}
