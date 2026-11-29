import { getCurrentUser } from "@/lib/auth";
import { sha256 } from "@/lib/crypto";
import { listMyViewingBookingDetails } from "@/lib/repositories/portal-records";
import { viewingCalendar } from "@/lib/viewing-calendar";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const headers = { "Cache-Control": "private, no-store" };
  const user = await getCurrentUser();
  if (!user?.personId) return new Response("Logga in på Mina sidor för att öppna kalenderposten.", { status: 401, headers });
  const { id } = await context.params;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return new Response("Visningen hittades inte.", { status: 404, headers });
  const booking = (await listMyViewingBookingDetails({ bookingId: id }))[0];
  if (!booking || booking.id !== id) return new Response("Visningen är inte tillgänglig. Den kan vara avbokad eller redan ha passerat.", { status: 404, headers });
  const calendar = viewingCalendar({ uid: sha256(booking.id), title: booking.listingTitle, startsAt: booking.startsAt, endsAt: booking.endsAt, location: [booking.location, booking.address, booking.city].filter(Boolean).join(", "), waitlisted: booking.status === "WAITLISTED" });
  return new Response(calendar, { headers: { ...headers, "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="visning.ics"', "X-Content-Type-Options": "nosniff" } });
}
