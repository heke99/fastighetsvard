/** A missing/malformed post-commit receipt is an uncertain outcome, not input validation. */
export function maintenanceCreationReceipt(value: Record<string, unknown> | null | undefined) {
  if (!value || typeof value.id !== "string" || !value.id.trim() ||
      typeof value.requestNumber !== "number" || !Number.isSafeInteger(value.requestNumber) || value.requestNumber < 1 ||
      typeof value.title !== "string" || !value.title.trim() || value.status !== "RECEIVED") {
    throw new Error("Felanmälan saknar en verifierbar skapandekvittens.");
  }
  return { id: value.id, request_number: value.requestNumber, title: value.title, status: value.status };
}
