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
    description: "Sök och filtrera bland våra publicerade bostäder och lokaler.",
    basePath: "/lediga-objekt",
    searchParams: await searchParams,
  });
}
