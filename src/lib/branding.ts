import { getAppUrl } from "@/lib/app-url";
import { cleanEnvValue } from "@/lib/env-value";

export interface BrandingConfig {
  brandName: string;
  brandSlug: string;
  legalName: string;
  legalDisplayName: string;
  organizationNumber: string;
  portalName: string;
  tagline: string;
  description: string;
  appUrl: string;
  supportEmail: string;
  privacyEmail: string;
  leasingEmail: string;
  faultReportEmail: string;
  phone: ContactPhone | null;
  emergencyPhone: ContactPhone | null;
  postalAddress: string;
}

type ContactPhone = { display: string; href: string };

function contactPhone(name: string): ContactPhone | null {
  const display = cleanEnvValue(process.env[name]);
  const href = cleanEnvValue(process.env[`${name}_HREF`]);
  if (!display || !href || !/^\+[1-9]\d{6,14}$/.test(href)) return null;
  const digits = display.replace(/[\s().-]/g, "");
  const normalized = digits.startsWith("0") ? `+46${digits.slice(1)}` : digits;
  if (normalized !== href || /^\+46(?:70|13)0+$/.test(href)) return null;
  if (href.startsWith("+4610") && !/^\+4610[1-8]\d{6}$/.test(href)) return null;
  return { display, href };
}

function value(name: string, fallback: string): string {
  return cleanEnvValue(process.env[name]) ?? fallback;
}

const GENERAL_EMAIL = "info@faddebo.se";
const FAULT_REPORT_EMAIL = "felanmalan@faddebo.se";

/**
 * Icke-hemlig FaddeBo-konfiguration. Juridiska uppgifter kan konfigureras per
 * miljö, medan kontaktadresserna är låsta till den canonical faddebo.se-domänen.
 */
export function getBranding(): BrandingConfig {
  const brandName = value("BRAND_NAME", "FaddeBo");
  const legalName = value("BRAND_LEGAL_NAME", "Östgöta El Teknik AB");
  const organizationNumber = value("BRAND_ORGANIZATION_NUMBER", "559350-5620");
  return {
    brandName,
    brandSlug: value("BRAND_SLUG", "faddebo"),
    legalName,
    legalDisplayName: value(
      "BRAND_LEGAL_DISPLAY_NAME",
      `${brandName} – ett varumärke inom ${legalName}, org.nr ${organizationNumber}`
    ),
    organizationNumber,
    portalName: value("BRAND_PORTAL_NAME", "Mina sidor"),
    tagline: value("BRAND_TAGLINE", "Boende nära dig"),
    description: value(
      "BRAND_DESCRIPTION",
      `${brandName} förvaltar bostäder och lokaler i Vadstena, Boxholm och Skänninge.`
    ),
    appUrl: getAppUrl(),
    // FaddeBo is a single-brand installation. Contact addresses are canonical
    // constants so stale Vercel variables cannot reintroduce the old domain.
    supportEmail: GENERAL_EMAIL,
    privacyEmail: GENERAL_EMAIL,
    leasingEmail: GENERAL_EMAIL,
    faultReportEmail: FAULT_REPORT_EMAIL,
    phone: contactPhone("BRAND_PHONE"),
    emergencyPhone: contactPhone("BRAND_EMERGENCY_PHONE"),
    postalAddress: value("BRAND_POSTAL_ADDRESS", "Vadstenagatan 5A, 596 33, Skänninge"),
  };
}
