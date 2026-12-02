import { ApiError } from "@/lib/api/auth";
import { apiJson, withApiAuth } from "@/lib/api/helpers";
import { readListingCatalogVisibility } from "@/lib/repositories/api-records";

export const GET = withApiAuth("listings:read", async (request, context) => {
  const ids = new URL(request.url).searchParams.getAll("id");
  if (ids.length < 1 || ids.length > 100 || ids.some(id => !/^[a-zA-Z0-9_-]{1,128}$/.test(id))) {
    throw new ApiError(400, "invalid_listing_ids", "Ange 1–100 giltiga annons-id:n som upprepade id-parametrar.");
  }
  const visibility = await readListingCatalogVisibility(context.organizationId, [...new Set(ids)]);
  const response = apiJson({ data: visibility.listings, meta: { checkedAt: visibility.checkedAt } }, 200, context);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
});
