import React from "react";
import { getBranding } from "@/lib/branding";

export function EmergencyContact() {
  const { emergencyPhone } = getBranding();
  if (!emergencyPhone) {
    return <>Använd jouruppgifterna för din fastighet om du har dem. Vid omedelbar fara, ring <a href="tel:112" className="min-w-11 inline-flex min-h-11 max-w-full items-center font-semibold text-brand-700 underline">112</a>.</>;
  }
  return (
    <>
      Jour dygnet runt:{" "}
      <a href={`tel:${emergencyPhone.href}`} className="font-semibold text-brand-700">
        {emergencyPhone.display}
      </a>. Vid omedelbar fara, ring <a href="tel:112" className="min-w-11 inline-flex min-h-11 max-w-full items-center font-semibold text-brand-700 underline">112</a>.
    </>
  );
}
