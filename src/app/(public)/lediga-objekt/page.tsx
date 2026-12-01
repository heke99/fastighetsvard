import { ListingSearchPage } from "@/components/ListingSearch";

export const metadata = { title: "Lediga bostäder och lokaler" };
export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return ListingSearchPage({
    title: "Lediga bostäder och lokaler",
    description: "Här finns våra aktuella annonser för bostäder och lokaler. Använd filtren för att anpassa din sökning.",
    basePath: "/lediga-objekt",
    searchParams: await searchParams,
  });
}
