export function reportCsv(records: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>): string {
  const lines = records.map((fields) => fields.map((field) => {
    const value = String(field ?? "");
    return /[;"\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
  }).join(";"));
  return "\uFEFF" + lines.join("\r\n");
}
