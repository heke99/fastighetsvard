import AdminPropertiesPage from "../page";

export default async function DetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  return <AdminPropertiesPage searchParams={Promise.resolve({ ...await searchParams, fastighet: id })} />;
}
