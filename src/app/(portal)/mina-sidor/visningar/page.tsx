import Link from "next/link";
import { redirect } from "next/navigation";
import { ViewingBookingForm } from "@/components/ViewingBookingForm";
import { getCurrentUser } from "@/lib/auth";
import { listMyViewingBookingDetails } from "@/lib/repositories/portal-records";
import { formatViewingDateTime } from "@/lib/viewing-time";

export const metadata = { title: "Mina visningar" };

export default async function MyViewingsPage({ searchParams }: { searchParams: Promise<{ sida?: string; bokning?: string }> }) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.personId) redirect("/logga-in?next=/mina-sidor/visningar");
  const { sida, bokning } = await searchParams;
  const parsedPage = Number(sida);
  const page = Number.isInteger(parsedPage) && parsedPage > 0 && parsedPage <= 10_000 ? parsedPage : 1;
  const bookingId = typeof bokning === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(bokning) ? bokning : undefined;
  const bookings = await listMyViewingBookingDetails({ page: bookingId ? 1 : page, bookingId });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-stone-900">Mina visningar</h1>
      {bookingId && <Link className="btn-secondary" href="/mina-sidor/visningar">Visa alla mina visningar</Link>}
      {bookings.length === 0 ? (
        <p className="card p-5 text-stone-600">Du har inga kommande visningar på den här sidan.</p>
      ) : (
        <ul className="space-y-2">
          {bookings.slice(0, 50).map((item) => (
            <li key={item.id} id={`visning-${item.id}`} className="card flex scroll-mt-24 flex-wrap items-center justify-between gap-3 p-5">
              <div>
                <h2 className="font-semibold">{item.listingTitle}</h2>
                <p>{formatViewingDateTime(item.startsAt)} – {formatViewingDateTime(item.endsAt)}</p>
                <p>{item.address}, {item.city}</p>
                {item.location ? <p className="mt-1 whitespace-pre-wrap break-words text-sm">Mötesplats: {item.location}</p> : <p className="mt-1 text-sm text-stone-600">Mötesplats är inte angiven. <Link className="text-brand-700 underline" href="/kontakt">Kontakta oss inför visningen</Link>.</p>}
                <p className="mt-1 text-sm text-stone-600">{item.status === "WAITLISTED" ? "På väntelista" : "Bokad"}</p>
                <a className="btn-secondary mt-3" href={`/api/auth/viewings/${encodeURIComponent(item.id)}/calendar`}>Lägg till i kalendern (.ics)</a>
                {item.status === "WAITLISTED" && <p className="mt-1 text-xs text-stone-600">Visningen visas som preliminär i kalendern. En plats på väntelistan är inte en bekräftad bokning. Om annonsen avslutas erbjuds inga nya platser från väntelistan.</p>}
              </div>
              <ViewingBookingForm id={item.id} intent="cancel" />
            </li>
          ))}
        </ul>
      )}
      {!bookingId && (page > 1 || bookings.length > 50) && (
        <nav aria-label="Sidor med visningsbokningar" className="flex gap-2">
          {page > 1 && <Link className="btn-secondary" href={`?sida=${page - 1}`}>Föregående</Link>}
          {bookings.length > 50 && <Link className="btn-secondary" href={`?sida=${page + 1}`}>Nästa</Link>}
        </nav>
      )}
    </div>
  );
}
