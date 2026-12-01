import "server-only";
import { removeQueuedListingMedia } from "@/lib/repositories/listing-media-deletion";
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

/**
 * Hämtar en mediapost och verifierar samtidigt att objektet tillhör
 * organisationen. Utan organisationskopplingen skulle ett gissat media-id
 * kunna raderas från en annan organisation.
 */
async function getOwnedMedia(input: {
  organizationId: string;
  mediaId: string;
}): Promise<UnitMediaRecord | null> {
  const admin = createAdminClient();
  const { data: media, error } = await admin
    .from("UnitMedia")
    .select("id,unitId,kind,url,caption,sortOrder,storageKey")
    .eq("id", input.mediaId)
    .maybeSingle();
  if (error) throw new Error(`Mediaposten kunde inte läsas (${error.code}).`);
  if (!media) return null;

  const { data: unit, error: unitError } = await admin
    .from("Unit")
    .select("id")
    .eq("id", media.unitId)
    .eq("organizationId", input.organizationId)
    .maybeSingle();
  if (unitError) throw new Error(`Objektet kunde inte verifieras (${unitError.code}).`);
  if (!unit) return null;

  return media as UnitMediaRecord;
}

export async function listUnitMedia(input: {
  organizationId: string;
  unitId: string;
  listingId?: string;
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
  if (input.listingId) {
    const {data: listing,error: listingError}=await admin.from("Listing").select("id").eq("id",input.listingId).eq("organizationId",input.organizationId).eq("unitId",input.unitId).maybeSingle();
    if(listingError)throw listingError;
    if(!listing)return [];
    const {data,error}=await readAllRelationRows(afterId=>{
      const page=admin.from("ListingMedia").select("id,mediaId,caption,sortOrder,createdAt,media:UnitMedia!inner(id,unitId,kind,url,storageKey)").eq("listingId",input.listingId!).order("id").limit(RELATION_PAGE_SIZE);
      return afterId===null?page:page.gt("id",afterId);
    });
    if(error)throw error;
    return ((data??[]) as unknown as Array<{media:UnitMediaRecord;caption:string|null;sortOrder:number;createdAt:string;mediaId:string}>).sort((a,b)=>a.sortOrder-b.sortOrder||a.createdAt.localeCompare(b.createdAt)||a.mediaId.localeCompare(b.mediaId)).map(row=>({...row.media,caption:row.caption,sortOrder:row.sortOrder}));
  }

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

/**
 * Tar bort både databasposten och filen i Storage. Databasposten tas bort
 * först: en kvarlämnad fil utan post är ofarlig, medan en post som pekar på en
 * raderad fil ger en trasig bild i annonsen.
 */
export async function deleteUnitMedia(input: {
  organizationId: string;
  mediaId: string;
}): Promise<{ deleted: boolean; unitId?: string; storageRemoved: boolean }> {
  const media = await getOwnedMedia(input);
  if (!media) return { deleted: false, storageRemoved: false };

  const admin = createAdminClient();
  const { error } = await admin.from("UnitMedia").delete().eq("id", media.id);
  if (error) throw new Error(`Mediaposten kunde inte tas bort (${error.code}).`);

  const storageRemoved = !media.storageKey || await removeQueuedListingMedia(media.storageKey);

  return { deleted: true, unitId: media.unitId, storageRemoved };
}

export async function updateUnitMediaCaption(input: {
  organizationId: string;
  mediaId: string;
  caption: string | null;
}): Promise<boolean> {
  const media = await getOwnedMedia(input);
  if (!media) return false;

  const { data, error } = await createAdminClient().from("UnitMedia")
    .update({ caption: input.caption })
    .eq("id", media.id)
    .eq("unitId", media.unitId)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(`Bildtexten kunde inte uppdateras (${error.code}).`);
  return Boolean(data);
}

/**
 * Gör en bild till omslagsbild genom att flytta den först i sorteringen.
 * Övriga bilder skjuts ned ett steg så att ordningen förblir stabil.
 */
export async function setUnitMediaCover(input: {
  organizationId: string;
  mediaId: string;
}): Promise<{ updated: boolean; unitId?: string }> {
  const media = await getOwnedMedia(input);
  if (!media || media.kind !== "IMAGE") return { updated: false };

  const { data, error } = await createAdminClient().rpc("set_listing_media_cover", {
    p_organization_id: input.organizationId,
    p_unit_id: media.unitId,
    p_media_id: media.id,
  });
  if (error) throw new Error(`Mediaordningen kunde inte uppdateras (${error.code}).`);
  return { updated: data === true, unitId: media.unitId };
}
