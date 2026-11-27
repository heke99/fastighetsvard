import { ListingSearchPage } from "@/components/ListingSearch";

export const metadata = { title: "Lediga parkeringsplatser" };
export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return ListingSearchPage({
    title: "Lediga parkeringsplatser",
    description: "Hitta en ledig parkeringsplats.",
    category: "PARKING",
    basePath: "/parkering",
    searchParams: await searchParams,
  });
}
