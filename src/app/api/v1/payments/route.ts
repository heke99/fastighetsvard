import { withApiAuth, parsePagination, paginatedResponse } from "@/lib/api/helpers";
import { ApiError } from "@/lib/api/auth";
import { serializePayment } from "@/lib/api/serializers";
import { listOrganizationRecords } from "@/lib/repositories/api-records";

function parsePaymentDate(value: string | null, parameter: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new ApiError(400, "invalid_date", `Ogiltigt datum för ${parameter}.`);
  }
  return date.toISOString();
}

export const GET = withApiAuth("payments:read", async (req, ctx) => {
  const url = new URL(req.url);
  const pagination = parsePagination(req);
  const from = parsePaymentDate(url.searchParams.get("from"), "from");
  const to = parsePaymentDate(url.searchParams.get("to"), "to");

  const { items, total } = await listOrganizationRecords({
    table: "Payment",
    columns: "id,amount,currency,paidAt,method,reference,createdAt",
    organizationId: ctx.organizationId,
    filters: [
      ...(from ? [{ column: "paidAt", operator: "gte" as const, value: from }] : []),
      ...(to ? [{ column: "paidAt", operator: "lte" as const, value: to }] : []),
    ],
    order: { column: "paidAt", ascending: false },
    skip: pagination.skip,
    take: pagination.take,
  });

  return paginatedResponse(items.map(serializePayment), total, pagination, ctx);
});
