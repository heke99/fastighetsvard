/** Server-only checks. Existing contract imports can still be read or cancelled while paused. */
export function contactImportAllowed(permissions: string[]) {
  return process.env.FADDEBO_CONTACT_IMPORT_ENABLED === "true" &&
    (permissions.includes("*") || permissions.includes("imports:contacts"));
}

export function assertContractImportRunning() {
  if (process.env.FADDEBO_CONTRACT_IMPORT_PAUSED === "true") {
    throw new Error("Avtalsimporten är pausad. Sparade jobb kan fortfarande läsas och avslutas.");
  }
}
