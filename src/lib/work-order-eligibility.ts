export function canCreateWorkOrderForRequest(
  requestStatus: string,
  orders: readonly { status?: string }[],
) {
  return !["CLOSED", "REJECTED"].includes(requestStatus)
    && orders.every(({ status }) => status === "CANCELLED" || status === "INVOICED");
}
