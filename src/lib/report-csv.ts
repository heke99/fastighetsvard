export function reportCsv(records: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>): string {
  const lines = records.map((fields) => fields.map((field) => {
    // Spreadsheet formula escaping applies only to text; preserve real numeric values.
    const raw = String(field ?? "");
    const value = typeof field === "string" && /^(?:[\t\r\n]|\s*[=+\-@])/u.test(raw) ? "'" + raw : raw;
    return /^\s|\s$|[;"\r\n]/u.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
  }).join(";"));
  return "\uFEFF" + lines.join("\r\n");
}
