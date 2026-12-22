export interface ImportRowResult {
  row: number;
  status: "created" | "skipped" | "error";
  message: string;
  decision?: string;
  rowId?: string;
  sourceHash?: string;
  contractId?: string;
  personId?: string;
}

export interface TenantImportProgress {
  id: string;
  status: string;
  totalRows: number;
  processedRows: number;
  successRows: number;
  errorRows: number;
  skippedRows: number;
  complete: boolean;
  pausedAt?: string | null;
  retainedUntil?: string | null;
  mappedSourceHash?: string | null;
  finishReason?: "operator" | "source_expired" | null;
  rowResults: ImportRowResult[];
}

export function tenantImportMessage(job: TenantImportProgress): string {
  if (job.status === "FAILED") {
    const reason = tenantImportFinishLabel(job.finishReason);
    const retention = job.retainedUntil
      ? `Underlaget finns kvar till ${new Date(job.retainedUntil).toLocaleString("sv-SE",{timeZone:"Europe/Stockholm"})} svensk tid.`
      : "Det sparade underlaget har raderats.";
    return `${reason}. ${job.successRows} skapade, ${job.totalRows - job.processedRows} obehandlade. ${retention}`;
  }
  if (!job.complete && job.pausedAt) return `Pausad. ${job.processedRows} av ${job.totalRows} rader klara. ${job.totalRows-job.processedRows} obehandlade.`;
  if (!job.complete) return `${job.processedRows} av ${job.totalRows} rader klara. Bekräftade rader är sparade och importen kan fortsätta efter ett avbrott.`;
  return `Import klar: ${job.successRows} skapade, ${job.skippedRows} överhoppade, ${job.errorRows} fel.`;
}


export function tenantImportFinishLabel(reason: unknown): string {
  if (reason === "operator") return "Avbruten av förvaltaren";
  if (reason === "source_expired") return "Källunderlaget har gått ut";
  return "Avslutad utan registrerad orsak";
}
