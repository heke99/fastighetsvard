import Link from "next/link";
import { redirect } from "next/navigation";
import { ViewingBookingForm } from "@/components/ViewingBookingForm";
import { getCurrentUser } from "@/lib/auth";
import { listMyViewingBookings } from "@/lib/repositories/portal-records";
import { formatViewingDateTime } from "@/lib/viewing-time";

export const metadata = { title: "Mina visningar" };

export default async function MyViewingsPage({ searchParams }: { searchParams: Promise<{ sida?: string }> }) {
  const user = await getCurrentUser();
  if (!user?.personId) redirect("/logga-in?next=/mina-sidor/visningar");
  const { sida } = await searchParams;
  const parsedPage = Number(sida);
  const page = Number.isInteger(parsedPage) && parsedPage > 0 && parsedPage <= 10_000 ? parsedPage : 1;
  const bookings = await listMyViewingBookings({ offset: (page - 1) * 50 });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-stone-900">Mina visningar</h1>
      {bookings.length === 0 ? (
        <p className="card p-5 text-stone-600">Du har inga kommande visningar på den här sidan.</p>
      ) : (
        <ul className="space-y-2">
          {bookings.slice(0, 50).map((item) => (
            <li key={item.id} className="card flex flex-wrap items-center justify-between gap-3 p-5">
              <div>
                <h2 className="font-semibold">{item.listingTitle}</h2>
                <p>{formatViewingDateTime(item.startsAt)}{item.location ? ` · ${item.location}` : ""}</p>
                <p className="mt-1 text-sm text-stone-600">{item.status === "WAITLISTED" ? "På väntelista" : "Bokad"}</p>
              </div>
              <ViewingBookingForm id={item.id} intent="cancel" />
            </li>
          ))}
        </ul>
      )}
      {(page > 1 || bookings.length > 50) && (
        <nav aria-label="Sidor med visningsbokningar" className="flex gap-2">
          {page > 1 && <Link className="btn-secondary" href={`?sida=${page - 1}`}>Föregående</Link>}
          {bookings.length > 50 && <Link className="btn-secondary" href={`?sida=${page + 1}`}>Nästa</Link>}
        </nav>
      )}
    </div>
  );
}
