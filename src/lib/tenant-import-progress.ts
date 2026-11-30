export interface ImportRowResult {
  row: number;
  status: "created" | "skipped" | "error";
  message: string;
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
  rowResults: ImportRowResult[];
}

export function tenantImportMessage(job: TenantImportProgress): string {
  if (job.status === "FAILED") return `Importen är avslutad. ${job.processedRows} av ${job.totalRows} rader har behandlats. Det sparade underlaget har raderats; välj filen igen om du vill starta en ny import.`;
  if (!job.complete) return `${job.processedRows} av ${job.totalRows} rader klara. Bekräftade rader är sparade och importen kan fortsätta efter ett avbrott.`;
  return `Import klar: ${job.successRows} skapade, ${job.skippedRows} överhoppade, ${job.errorRows} fel.`;
}
