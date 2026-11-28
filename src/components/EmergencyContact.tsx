import React from "react";
import { getBranding } from "@/lib/branding";

export function EmergencyContact() {
  const { emergencyPhone } = getBranding();
  if (!emergencyPhone) {
    return <>Använd jouruppgifterna för din fastighet om du har dem. Vid omedelbar fara, ring 112.</>;
  }
  return (
    <>
      Jour dygnet runt:{" "}
      <a href={`tel:${emergencyPhone.href}`} className="font-semibold text-brand-700">
        {emergencyPhone.display}
      </a>
    </>
  );
}
