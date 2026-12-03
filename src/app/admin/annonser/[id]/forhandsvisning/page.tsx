import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { formatDate, formatSek } from "@/components/ListingCard";
import { ListingPhoto } from "@/components/ListingPhoto";
import { getCurrentUser } from "@/lib/auth";
import { formatListingDeadline } from "@/lib/listing-deadline";
import { propertyScopeForPermission } from "@/lib/permissions";
import { getAdminListingPreview } from "@/lib/repositories/admin-records";
import { listUnitMedia } from "@/lib/repositories/media-operations";
import { getPublicListingBySlug } from "@/lib/repositories/public-catalog";
import { readListingPublicationReadiness } from "@/lib/repositories/rental-operations";

export const metadata = {
  title: "Admin – Förhandsgranska annons",
  robots: { index: false, follow: false },
};

export default async function AdminListingPreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId) redirect("/admin");
  const scope = propertyScopeForPermission(user, "listings", "read");
  if (scope?.length === 0) redirect("/admin");

  const { id } = await params;
  const preview = await getAdminListingPreview(user.organizationId, id, scope);
  if (!preview) notFound();

  const { listing, unit } = preview;
  const [media, publicListing, readiness] = await Promise.all([
    listUnitMedia({ organizationId: user.organizationId, unitId: unit.id }),
    listing.status === "PUBLISHED" ? getPublicListingBySlug(listing.slug) : null,
    readListingPublicationReadiness(id),
  ]);
  const images = media.filter((item) => item.kind === "IMAGE");
  const floorplans = media.filter((item) => item.kind === "FLOORPLAN");
  const isSale = listing.category === "SALE";
  const amount = isSale ? listing.price ?? unit.price : listing.rent ?? unit.rent;
  const savedMoveInDate = !listing.moveInDate || (unit.availableFrom && unit.availableFrom > listing.moveInDate)
    ? unit.availableFrom : listing.moveInDate;
  const moveInDate = readiness?.moveInDate ?? savedMoveInDate;
  const facts = [
    ["Objektsnummer", unit.unitNumber],
    [isSale ? "Pris" : "Hyra", amount == null ? "Saknas" : `${formatSek(amount)} ${isSale ? "kr" : "kr/mån"}`],
    ...(unit.rooms != null ? [["Antal rum", String(unit.rooms)]] : []),
    ...(unit.livingArea != null ? [["Boyta", `${unit.livingArea} m²`]] : []),
    ...(moveInDate ? [["Tillträde", formatDate(moveInDate)]] : []),
    ...(listing.applicationDeadline ? [["Sista ansökningsdag", formatListingDeadline(listing.applicationDeadline)]] : []),
    ...(listing.contactName ? [["Kontaktperson", listing.contactName]] : []),
    ...(listing.contactEmail ? [["Kontakt-e-post", listing.contactEmail]] : []),
  ];

  return (
    <article className="mx-auto max-w-4xl space-y-6">
      <Link href="/admin/annonser" className="inline-flex min-h-11 min-w-11 items-center text-sm font-medium text-brand-700 underline">Till annonser</Link>
      <header className="space-y-2">
        <p className="text-sm text-stone-600">Intern förhandsvisning</p>
        <h1 className="text-3xl font-bold text-stone-900">{listing.title}</h1>
        <p className="text-stone-600">{unit.address}, {unit.city}</p>
      </header>
      {images.length > 0 && (
        <section aria-label="Objektbilder" className="grid gap-4 sm:grid-cols-2">
          {images.map((image, index) => (
            <figure key={image.id} className={index === 0 ? "sm:col-span-2" : undefined}>
              <div className="relative aspect-video overflow-hidden rounded-lg bg-stone-100">
                <ListingPhoto src={image.url} alt={image.caption ?? `Objektbild ${index + 1}`}
                  sizes={index === 0 ? "(min-width: 1024px) 900px, 100vw" : "(min-width: 640px) 50vw, 100vw"}
                  className="object-cover" priority={index === 0} />
              </div>
            </figure>
          ))}
        </section>
      )}
      <section className="card space-y-4 p-5">
        <h2 className="text-lg font-semibold">Om objektet</h2>
        <p className="whitespace-pre-wrap text-stone-700">{listing.description}</p>
        <dl className="grid gap-4 sm:grid-cols-2">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-stone-600">{label}</dt>
              <dd className="font-medium text-stone-900">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      {floorplans.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Planritningar</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {floorplans.map((image, index) => (
              <div key={image.id} className="relative aspect-video rounded-lg bg-stone-100">
                <ListingPhoto src={image.url} alt={image.caption ?? `Planritning ${index + 1}`}
                  sizes="(min-width: 640px) 50vw, 100vw" className="object-contain" />
              </div>
            ))}
          </div>
        </section>
      )}
      {publicListing?.id === listing.id && (
        <Link href={`/annons/${listing.slug}`} className="inline-flex min-h-11 min-w-11 items-center text-sm font-medium text-brand-700 underline">Öppna den publika annonsen</Link>
      )}
    </article>
  );
}
