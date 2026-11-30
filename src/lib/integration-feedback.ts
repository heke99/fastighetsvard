export const SYNC_JOB_LABELS: Record<string, string> = { customers: "Kunder", invoices: "Fakturor", payments: "Betalningar", full: "Allt" };
export const SYNC_STATUS_LABELS: Record<string, string> = { PENDING: "Väntar", RUNNING: "Pågår", COMPLETED: "Klar", COMPLETED_WITH_ERRORS: "Klar med granskningsbehov", FAILED: "Misslyckad" };

export function integrationFailureHelp(status: string, error?: string | null): string | null {
  if (status === "COMPLETED_WITH_ERRORS") return error
    ? "Vissa delar kunde inte slutföras. Kontrollera Synkjobb och återuppta de kvarvarande posterna. Redan sparade resultat bevaras."
    : "Vissa poster behöver åtgärdas i granskningskön. Öppna posterna och kontrollera kopplingarna innan du kör om.";
  if (status !== "FAILED") return null;
  if (error && /provider|leverantör|registrera/i.test(error)) return "Anslutningens leverantör stöds inte av den här installationen. Kontakta systemansvarig innan du kör om.";
  if (error && /401|403|behörig|credential|token|unauthorized/i.test(error)) return "Kontrollera att anslutningens åtkomst är giltig och har rätt behörigheter innan du kör om.";
  return "Synkroniseringen kunde inte slutföras. Kontrollera leverantörens tillgänglighet och senaste synkjobb innan du försöker igen.";
}
