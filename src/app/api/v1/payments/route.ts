import { withApiAuth, parsePagination, paginatedResponse } from "@/lib/api/helpers";
import { parseApiTimestampRange } from "@/lib/api/date-filters";
import { serializePayment } from "@/lib/api/serializers";
import { listOrganizationRecords } from "@/lib/repositories/api-records";

export const GET = withApiAuth("payments:read", async (req, ctx) => {
  const url = new URL(req.url);
  const pagination = parsePagination(req);
  const { from, to } = parseApiTimestampRange(url.searchParams.get("from"), url.searchParams.get("to"));

  const { items, total } = await listOrganizationRecords({
    table: "Payment",
    columns: "id,amount,currency,paidAt,method,reference,createdAt",
    organizationId: ctx.organizationId,
    filters: [
      ...(from ? [{ column: "paidAt", operator: "gte" as const, value: from }] : []),
      ...(to ? [{ column: "paidAt", ...to }] : []),
    ],
    order: { column: "paidAt", ascending: false },
    skip: pagination.skip,
    take: pagination.take,
  });

  return paginatedResponse(items.map(serializePayment), total, pagination, ctx);
});
