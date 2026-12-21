import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { listingMediaOfKind } from "@/lib/listing-image";
import "server-only";
import { cache } from "react";
import type { PostgrestError } from "@supabase/supabase-js";
import type { ListingCategory, UnitType } from "@/lib/database-types";
import { getBranding } from "@/lib/branding";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const LISTING_COLUMNS = [
  "id", "slug", "title", "description", "category", "publishedAt",
  "applicationDeadline", "moveInDate", "rent", "price", "contactName",
  "contactEmail", "contactPhone", "seoTitle", "seoDescription", "featured",
  "unitId", "unitNumber", "apartmentNumber", "unitType", "address",
  "postalCode", "city", "area", "floorLevel", "rooms", "livingArea",
  "secondaryArea", "unitRent", "unitPrice", "operatingCost", "deposit",
  "availableFrom", "noticePeriodMonths", "hasElevator", "hasBalcony",
  "hasPatio", "hasStorage", "hasParking", "furnished", "accessible",
  "petsAllowed", "internetIncluded", "tvIncluded", "heatingIncluded",
  "waterIncluded", "electricityIncluded", "shortTermAllowed",
  "seniorHousing", "studentHousing", "propertyName", "energyClass",
  "yearBuilt", "media", "viewings",
].join(",");

const PUBLIC_CATEGORIES = ["RENTAL", "COMMERCIAL"] as const;
const PUBLIC_UNIT_TYPES = ["APARTMENT", "STUDENT", "SHORT_TERM", "COMMERCIAL", "OFFICE", "RETAIL", "WAREHOUSE"] as const;

const CARD_COLUMNS = "id,slug,title,description,category,publishedAt,moveInDate,rent,price,featured,unitId,unitType,address,city,area,rooms,livingArea,unitRent,unitPrice,media";

export interface PublicListingSearchParams {
  includeTotal?: boolean;
  q?: string;
  propertyId?: string;
  category?: ListingCategory;
  categories?: ListingCategory[];
  type?: UnitType;
  city?: string;
  area?: string;
  rentMin?: number;
  rentMax?: number;
  priceMin?: number;
  priceMax?: number;
  roomsMin?: number;
  livingAreaMin?: number;
  moveInBefore?: Date;
  floorMin?: number;
  elevator?: boolean;
  balcony?: boolean;
  patio?: boolean;
  furnished?: boolean;
  accessible?: boolean;
  pets?: boolean;
  parking?: boolean;
  storage?: boolean;
  shortTerm?: boolean;
  student?: boolean;
  senior?: boolean;
  featured?: boolean;
  sort?: "latest" | "rent_asc" | "rent_desc" | "price_asc" | "price_desc" | "area_desc" | "move_in";
  page?: number;
  perPage?: number;
}

function fail(operation: string, error: PostgrestError): never {
  throw new Error(`${operation} misslyckades (${error.code}).`);
}

function brandSlug(): string {
  return getBranding().brandSlug;
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

function array(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    : [];
}

function mapListing(row: Record<string, unknown>, cardOnly = false): Record<string, any> {
  const allMedia = array(row.media);
  const media = cardOnly ? listingMediaOfKind(allMedia, "IMAGE").slice(0, 1) : allMedia;
  const viewings = cardOnly ? [] : array(row.viewings);
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    category: row.category,
    status: "PUBLISHED",
    publishedAt: row.publishedAt,
    applicationDeadline: row.applicationDeadline,
    moveInDate: row.moveInDate,
    rent: row.rent,
    price: row.price,
    contactName: row.contactName,
    contactEmail: row.contactEmail,
    contactPhone: row.contactPhone,
    seoTitle: row.seoTitle,
    seoDescription: row.seoDescription,
    featured: row.featured,
    viewings,
    unit: {
      id: row.unitId,
      unitNumber: row.unitNumber,
      apartmentNumber: row.apartmentNumber,
      type: row.unitType,
      address: typeof row.address === "string" ? row.address.trim() : row.address,
      postalCode: row.postalCode,
      city: typeof row.city === "string" ? row.city.trim() : row.city,
      area: row.area,
      floorLevel: row.floorLevel,
      rooms: row.rooms,
      livingArea: row.livingArea,
      secondaryArea: row.secondaryArea,
      rent: row.unitRent,
      price: row.unitPrice,
      operatingCost: row.operatingCost,
      deposit: row.deposit,
      availableFrom: row.availableFrom,
      noticePeriodMonths: row.noticePeriodMonths,
      hasElevator: row.hasElevator,
      hasBalcony: row.hasBalcony,
      hasPatio: row.hasPatio,
      hasStorage: row.hasStorage,
      hasParking: row.hasParking,
      furnished: row.furnished,
      accessible: row.accessible,
      petsAllowed: row.petsAllowed,
      internetIncluded: row.internetIncluded,
      tvIncluded: row.tvIncluded,
      heatingIncluded: row.heatingIncluded,
      waterIncluded: row.waterIncluded,
      electricityIncluded: row.electricityIncluded,
      shortTermAllowed: row.shortTermAllowed,
      seniorHousing: row.seniorHousing,
      studentHousing: row.studentHousing,
      media,
      property: {
        name: row.propertyName,
        energyClass: row.energyClass,
        yearBuilt: row.yearBuilt,
      },
    },
  };
}

export async function searchPublicListings(params: PublicListingSearchParams) {
  const supabase = await createServerSupabaseClient();
  const requestedPage = Math.floor(params.page ?? 1);
  const page = Number.isSafeInteger(requestedPage) ? Math.max(1, Math.min(100000, requestedPage)) : 1;
  const requestedSize = Math.floor(params.perPage ?? 12);
  const perPage = Number.isSafeInteger(requestedSize) ? Math.min(48, Math.max(1, requestedSize)) : 12;
  let query = supabase
    .from("published_listing_catalog")
    .select(CARD_COLUMNS, params.includeTotal === false ? undefined : { count: "exact" })
    .eq("brandSlug", brandSlug())
    .in("category", [...PUBLIC_CATEGORIES])
    .in("unitType", [...PUBLIC_UNIT_TYPES]);

  if (params.propertyId) query = query.eq("propertyId", params.propertyId);
  if (params.category) query = query.eq("category", params.category);
  if (params.categories?.length) query = query.in("category", params.categories);
  if (params.type) query = query.eq("unitType", params.type);
  if (params.city?.trim()) {
    // Match old untrimmed rows before pagination, treating regex characters as literals.
    const literal = params.city.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    query = query.regexIMatch("city", `^[[:space:]]*${literal}[[:space:]]*$`);
  }
  if (params.area) query = query.ilike("area", `%${escapeLike(params.area)}%`);
  if (params.rentMin !== undefined) query = query.gte("rent", params.rentMin);
  if (params.rentMax !== undefined) query = query.lte("rent", params.rentMax);
  if (params.priceMin !== undefined) query = query.gte("price", params.priceMin);
  if (params.priceMax !== undefined) query = query.lte("price", params.priceMax);
  if (params.roomsMin !== undefined) query = query.gte("rooms", params.roomsMin);
  if (params.livingAreaMin !== undefined) query = query.gte("livingArea", params.livingAreaMin);
  if (params.floorMin !== undefined) query = query.gte("floorLevel", params.floorMin);
  if (params.moveInBefore) query = query.lte("moveInDate", params.moveInBefore.toISOString());
  if (params.elevator) query = query.eq("hasElevator", true);
  if (params.balcony) query = query.eq("hasBalcony", true);
  if (params.patio) query = query.eq("hasPatio", true);
  if (params.furnished) query = query.eq("furnished", true);
  if (params.accessible) query = query.eq("accessible", true);
  if (params.pets) query = query.eq("petsAllowed", true);
  if (params.storage) query = query.eq("hasStorage", true);
  if (params.shortTerm) query = query.eq("shortTermAllowed", true);
  if (params.student) query = query.eq("studentHousing", true);
  if (params.senior) query = query.eq("seniorHousing", true);
  if (params.featured !== undefined) query = query.eq("featured", params.featured);
  if (params.q) query = query.ilike("searchText", `%${escapeLike(params.q)}%`);

  switch (params.sort) {
    case "rent_asc": query = query.order("rent", { ascending: true, nullsFirst: false }); break;
    case "rent_desc": query = query.order("rent", { ascending: false, nullsFirst: false }); break;
    case "price_asc": query = query.order("price", { ascending: true, nullsFirst: false }); break;
    case "price_desc": query = query.order("price", { ascending: false, nullsFirst: false }); break;
    case "area_desc": query = query.order("livingArea", { ascending: false, nullsFirst: false }); break;
    case "move_in": query = query.order("moveInDate", { ascending: true, nullsFirst: false }); break;
    default: query = query.order("publishedAt", { ascending: false, nullsFirst: false });
  }

  const ordered = query.order("id", { ascending: true });
  const { data, error, count } = await ordered.range((page - 1) * perPage, page * perPage - 1);
  if (error && error.code !== "PGRST103") fail("Publik annonssökning", error);
  let total = count ?? (data?.length ?? 0);
  if (error?.code === "PGRST103") {
    // Same filtered query, reset range; only one row is needed for the exact count.
    const fallback = await ordered.range(0, 0);
    if (fallback.error && fallback.error.code !== "PGRST103") fail("Publik annonssökning", fallback.error);
    total = fallback.count ?? 0;
  }
  return {
    items: (data ?? []).map((row) => mapListing(row as unknown as Record<string, unknown>,true)),
    total,
    page,
    perPage,
    totalPages: Math.ceil(total / perPage),
  };
}

export async function getPublicListingBySlug(slug: string) {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("published_listing_catalog")
    .select(LISTING_COLUMNS)
    .eq("brandSlug", brandSlug())
    .in("category", [...PUBLIC_CATEGORIES])
    .in("unitType", [...PUBLIC_UNIT_TYPES])
    .eq("slug", slug)
    .maybeSingle();
  if (error) fail("Publik annonsläsning", error);
  return data ? mapListing(data as unknown as Record<string, unknown>) : null;
}

export async function listPublishedCities(category?: ListingCategory) {
  const supabase = await createServerSupabaseClient();
  let query = supabase
    .from("published_listing_cities")
    .select("city")
    .eq("brandSlug", brandSlug())
    .in("category", [...PUBLIC_CATEGORIES])
    .order("city", { ascending: true });
  if (category) query = query.eq("category", category);
  const { data, error } = await query;
  if (error) fail("Publika annonsorter", error);
  const cities = new Map<string, string>();
  for (const row of data ?? []) {
    const city = String(row.city ?? "").trim();
    if (city) cities.set(city.toLocaleLowerCase("sv-SE"), city);
  }
  return [...cities.values()].sort((a, b) => a.localeCompare(b, "sv-SE"));
}

export async function listUpcomingUnits(limit = 4) {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("upcoming_unit_catalog")
    .select("id,unitNumber,unitType,address,postalCode,city,area,rooms,livingArea,availableFrom")
    .eq("brandSlug", brandSlug())
    .in("unitType", [...PUBLIC_UNIT_TYPES])
    .order("availableFrom", { ascending: true, nullsFirst: false })
    .order("id", { ascending: true })
    .limit(Math.min(12, Math.max(1, limit)));
  if (error) fail("Kommande objekt", error);
  return data ?? [];
}

export async function listPublicProperties() {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("public_property_catalog")
    .select("id,name,address,postalCode,city,municipality,yearBuilt,yearRenovated,energyClass,status,unitCount,photoUrl")
    .eq("brandSlug", brandSlug())
    .order("city", { ascending: true })
    .order("name", { ascending: true });
  if (error) fail("Publikt fastighetsbestånd", error);
  return data ?? [];
}

export async function getPublicProperty(id: string) {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("public_property_catalog")
    .select("id,name,address,postalCode,city,yearBuilt,energyClass,photoUrl")
    .eq("brandSlug", brandSlug())
    .eq("id", id)
    .maybeSingle();
  if (error) fail("Publik fastighetsinformation", error);
  return data;
}

export async function listFavoriteListingIds(personId: string) {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("Favorite")
    .select("listingId")
    .eq("personId", personId)
    .order("listingId", { ascending: true });
  if (error) fail("Favoriter", error);
  return new Set<string>((data ?? []).map((row) => String(row.listingId)));
}

export async function listPortalFavorites(personId: string, page = 1) {
  const supabase = await createServerSupabaseClient();
  const safePage = Number.isSafeInteger(page) && page > 0 && page <= 100_000 ? page : 1;
  const offset = (safePage - 1) * DEFAULT_PAGE_SIZE;
  const favoritePage = await supabase.from("Favorite")
    .select("listingId,publicLabel", { count: "exact" })
    .eq("personId", personId)
    .order("createdAt", { ascending: false }).order("id").range(offset, offset + DEFAULT_PAGE_SIZE - 1);
  if (favoritePage.error && favoritePage.error.code !== "PGRST103") fail("Favoriter", favoritePage.error);
  let total = favoritePage.count;
  if (favoritePage.error?.code === "PGRST103" && total == null) {
    const counted = await supabase.from("Favorite").select("id", { count: "exact", head: true }).eq("personId", personId);
    if (counted.error) fail("Antal favoriter", counted.error);
    total = counted.count;
  }
  const favorites = favoritePage.data ?? [];
  if (favorites.length === 0) return { listings: [], unavailable: [], total: total ?? 0 };

  const ids = favorites.map(favorite => favorite.listingId);
  const { data, error } = await supabase
    .from("published_listing_catalog")
    .select(CARD_COLUMNS)
    .eq("brandSlug", brandSlug())
    .in("category", [...PUBLIC_CATEGORIES])
    .in("unitType", [...PUBLIC_UNIT_TYPES])
    .in("id", ids);
  if (error) fail("Favoritannonser", error);
  const byId = new Map(
    (data ?? []).map((row) => {
      const listing = mapListing(row as unknown as Record<string, unknown>,true);
      return [String(listing.id), listing] as const;
    })
  );
  return {
    listings: ids.flatMap((id) => {
      const listing = byId.get(id);
      return listing ? [listing] : [];
    }),
    unavailable: favorites.filter(favorite => !byId.has(favorite.listingId))
      .map(favorite => ({ id: favorite.listingId, label: favorite.publicLabel })),
    total: total ?? 0,
  };
}

export async function isFavoriteListing(personId: string, listingId: string) {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("Favorite")
    .select("id")
    .eq("personId", personId)
    .eq("listingId", listingId)
    .limit(1)
    .maybeSingle();
  if (error) fail("Favoritstatus", error);
  return Boolean(data);
}

export const getCurrentActiveTenancy = cache(async () => {
  const supabase = await createServerSupabaseClient();
  let result = await supabase.rpc("current_active_tenancy_summary");
  // The read is idempotent. A dropped connection must not be interpreted as
  // an absent tenancy or change which actions are offered to the resident.
  if (result.error && (result.status === 0 || result.status >= 500)) {
    result = await supabase.rpc("current_active_tenancy_summary");
  }
  const { data, error } = result;
  if (error) fail("Aktivt hyresförhållande", error);
  return Array.isArray(data) && data.length > 0 ? data[0] as { address: string; city: string } : null;
});

export async function getCurrentActiveApplicationId(listingId: string): Promise<string | null> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.rpc("current_person_active_application_id", {
    p_listing_id: listingId,
  });
  if (error) fail("Aktiv ansökan", error);
  if (data === null || (typeof data === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(data))) return data;
  throw new Error("Ansökans sparade referens kunde inte verifieras.");
}

export async function listPublicSitemapPaths(): Promise<string[]> {
 const client=await createServerSupabaseClient(); const paths:string[]=[];
 for(const entry of [{table:"published_listing_catalog",column:"slug",prefix:"/annons/"},{table:"public_property_catalog",column:"id",prefix:"/vara-fastigheter/"}]){
   const size=500; let offset=0;
   while(true){
     let query=client.from(entry.table).select(entry.column).eq("brandSlug",brandSlug());
     if(entry.table==="published_listing_catalog") query=query.in("category",[...PUBLIC_CATEGORIES]).in("unitType",[...PUBLIC_UNIT_TYPES]);
     const {data,error}=await query.order(entry.column).range(offset,offset+size-1);
     if(error?.code==="PGRST103") break;
     if(error) fail("Sitemap",error);
     const rows=(data??[]) as unknown as Record<string,unknown>[];
     paths.push(...rows.map(row=>entry.prefix+encodeURIComponent(String(row[entry.column]))));
     if(rows.length<size) break;
     offset+=rows.length;
   }
 }
 return paths;
}
