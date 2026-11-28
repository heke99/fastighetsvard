import AdminUnitsPage from "../page";

export default async function DetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  return <AdminUnitsPage searchParams={Promise.resolve({ ...await searchParams, objekt: id })} />;
}
