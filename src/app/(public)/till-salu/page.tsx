import { ListingSearchPage } from "@/components/ListingSearch";

export const metadata = { title: "Objekt till salu" };
export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return ListingSearchPage({
    title: "Objekt till salu",
    description: "Se objekt som är till salu.",
    category: "SALE",
    basePath: "/till-salu",
    searchParams: await searchParams,
  });
}
