import { ListingSearchPage } from "@/components/ListingSearch";

export const metadata = { title: "Lediga bostäder" };
export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return ListingSearchPage({
    title: "Lediga bostäder",
    description: "Här hittar du våra annonserade hyreslägenheter. Använd filtren för att hitta en bostad som passar dig.",
    category: "RENTAL",
    basePath: "/lediga-bostader",
    searchParams: await searchParams,
  });
}
