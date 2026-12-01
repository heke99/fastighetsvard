import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

type Filter = {
  column: string;
  operator: "eq" | "gte" | "lte" | "ilike";
  value: string | number | boolean;
};

export async function listOrganizationRecords(input: {
  table: string;
  columns: string;
  organizationId: string;
  filters?: Filter[];
  order: { column: string; ascending: boolean };
  skip: number;
  take: number;
}): Promise<{ items: Record<string, any>[]; total: number }> {
  const admin = createAdminClient();
  let query = admin
    .from(input.table)
    .select(input.columns, { count: "exact" })
    .eq("organizationId", input.organizationId);
  for (const filter of input.filters ?? []) {
    if (filter.operator === "eq") query = query.eq(filter.column, filter.value);
    if (filter.operator === "gte") query = query.gte(filter.column, filter.value);
    if (filter.operator === "lte") query = query.lte(filter.column, filter.value);
    if (filter.operator === "ilike") query = query.ilike(filter.column, String(filter.value));
  }
  const { data, error, count } = await query
    .order(input.order.column, { ascending: input.order.ascending })
    .order("id", { ascending: true })
    .range(input.skip, input.skip + input.take - 1);
  if (error) throw new Error(`API-läsning av ${input.table} misslyckades (${error.code}).`);
  return {
    items: (data ?? []) as unknown as Record<string, any>[],
    total: count ?? 0,
  };
}

export async function readListingCatalogVisibility(organizationId: string, listingIds: string[]) {
  const { data, error } = await createAdminClient().rpc("reconcile_listing_catalog_visibility", {
    p_organization_id: organizationId,
    p_listing_ids: listingIds,
  });
  if (error || !data || !Array.isArray(data.listings) || typeof data.checkedAt !== "string") {
    throw new Error("Annonsers publika synlighet kunde inte hämtas.");
  }
  return data as {
    checkedAt: string;
    listings: { id: string; exists: boolean; isPublic: boolean; visibleFrom: string | null }[];
  };
}
