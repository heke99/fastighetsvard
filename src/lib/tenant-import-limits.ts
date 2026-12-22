export const MAX_IMPORT_BYTES = 750_000;
export const MAX_IMPORT_ROWS = 2_000;

export function importSourceError(source: string, rows?: number): string | undefined {
  if (new TextEncoder().encode(source).length > MAX_IMPORT_BYTES) return "Filen är för stor. Dela upp den i filer mindre än 750 kB.";
  if (source.includes("�") || source.includes("\0")) return "Filen innehåller skadade tecken. Kontrollera teckenkodningen.";
  if (rows === 0) return "Filen saknar datarader.";
  if (rows !== undefined && rows > MAX_IMPORT_ROWS) return "Importera högst 2 000 datarader åt gången.";
}

export function canRunImport(results: ReadonlyArray<{status: string}>) {
  return results.some(row => row.status === "created");
}
