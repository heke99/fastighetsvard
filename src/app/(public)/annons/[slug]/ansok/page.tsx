import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { authReturnHref } from "@/lib/auth-return";
import {
  getCurrentActiveApplicationId,
  getCurrentActiveTenancy,
  getPublicListingBySlug,
} from "@/lib/repositories/public-catalog";
import { getMyApplicationPrefill } from "@/lib/repositories/application-prefill";
import { ApplicationForm } from "./ApplicationForm";

export const metadata = { title: "Ansök om objekt" };
export const dynamic = "force-dynamic";

export default async function ApplyPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user) redirect(authReturnHref("/logga-in", `/annons/${encodeURIComponent(slug)}/ansok`));
  if (!user.personId) redirect("/mina-sidor/profil?komplettera=1");

  const listing = await getPublicListingBySlug(slug);
  if (!listing) notFound();

  const [activeContract, existingApplicationId, prefill] = await Promise.all([
    listing.category === "RENTAL" ? getCurrentActiveTenancy() : null,
    getCurrentActiveApplicationId(String(listing.id)),
    listing.category === "RENTAL" ? getMyApplicationPrefill() : null,
  ]);

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <nav aria-label="Brödsmulor" className="mb-4 text-sm text-stone-500">
        <Link href={`/annons/${listing.slug}`} className="hover:text-brand-700">
          ← Tillbaka till annonsen
        </Link>
      </nav>
      <h1 className="text-2xl font-bold text-stone-900 sm:text-3xl">
        Ansök om {listing.title}
      </h1>
      <p className="mt-1 text-stone-500">
        {listing.unit.address}, {listing.unit.city}
      </p>

      {existingApplicationId ? (
        <div className="card mt-6 p-6">
          <p className="font-semibold text-stone-900">Du har redan en ansökan för det här objektet.</p>
          <p className="mt-1 text-sm text-stone-600">
            <Link href={`/mina-sidor/ansokningar/${encodeURIComponent(existingApplicationId)}`} className="font-medium text-brand-700 underline">
              Visa din ansökan
            </Link>.
          </p>
        </div>
      ) : (
        <>
          {activeContract && (
            <div className="mt-6 rounded-xl bg-brand-50 p-4 text-sm text-brand-900">
              <p className="font-semibold">Du hyr redan {activeContract.address}, {activeContract.city}.</p>
              <p className="mt-1">
                Du kan ändå söka den här bostaden. Om du får den hjälper vi dig att
                samordna uppsägningen av ditt nuvarande avtal (intern omflyttning).
              </p>
            </div>
          )}
          <ApplicationForm
            key={listing.id}
            initialAnswers={prefill?.answers}
            priorSubmittedAt={prefill?.submittedAt}
            listingCategory={listing.category}
            listingId={listing.id}
            slug={listing.slug}
            hasActiveContract={Boolean(activeContract)}
            idempotencyKey={randomUUID()}
          />
        </>
      )}
    </div>
  );
}
