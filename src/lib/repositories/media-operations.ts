import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { readAllRelationRows, RELATION_PAGE_SIZE } from "@/lib/repositories/relation-pagination";

export interface UnitMediaRecord {
  id: string;
  unitId: string;
  kind: string;
  url: string;
  caption: string | null;
  sortOrder: number;
  storageKey: string | null;
}

export async function listUnitMedia(input: {
  organizationId: string;
  unitId: string;
}): Promise<UnitMediaRecord[]> {
  const admin = createAdminClient();
  const { data: unit, error: unitError } = await admin
    .from("Unit")
    .select("id")
    .eq("id", input.unitId)
    .eq("organizationId", input.organizationId)
    .maybeSingle();
  if (unitError) throw new Error(`Objektet kunde inte verifieras (${unitError.code}).`);
  if (!unit) return [];

  const { data, error } = await readAllRelationRows(afterId => {
    let query = admin.from("UnitMedia").select("id,unitId,kind,url,caption,sortOrder,storageKey,createdAt")
      .eq("unitId", input.unitId).order("id").limit(RELATION_PAGE_SIZE);
    if (afterId !== null) query = query.gt("id", afterId);
    return query;
  });
  if (error) throw new Error(`Objektets media kunde inte läsas (${error.code}).`);
  return (data ?? []).sort((a,b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .map(({createdAt: _createdAt, ...media}) => media);
}

export async function deleteUnitMedia(mediaId: string, expectedIds: string[]): Promise<boolean> {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("delete_listing_media_once", { p_media_id: mediaId, p_expected_ids: expectedIds });
  if (error) throw new Error(`Mediaposten kunde inte tas bort (${error.code}).`);
  return data === true;
}

export async function updateUnitMediaCaption(input: {
  mediaId: string;
  expectedVersion: number;
  caption: string | null;
}): Promise<{ status: "saved" | "conflict"; caption: string | null; captionVersion: number } | null> {
  const client = await createServerSupabaseClient();
  const { data, error } = await client.rpc("update_listing_media_caption_versioned", {
    p_media_id: input.mediaId,
    p_expected_version: input.expectedVersion,
    p_caption: input.caption,
  });
  if (error) throw new Error(`Alternativtexten kunde inte uppdateras (${error.code}).`);
  if (data === null) return null;
  if ((data.status !== "saved" && data.status !== "conflict")
    || (data.caption !== null && typeof data.caption !== "string")
    || !Number.isInteger(data.captionVersion)) throw new Error("Alternativtexten kunde inte bekräftas.");
  return data;
}
