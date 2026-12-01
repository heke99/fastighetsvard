import { utcTimestampForClient } from "@/lib/utc-timestamp";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { formatSek } from "@/components/ListingCard";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { OfferResponseForm } from "./OfferResponseForm";
import { isOpenOffer } from "@/lib/offer-availability";
import { contractDateLabel } from "@/lib/contract-presentation";

export function ApplicationOffer({ offer, isInternalTransfer }: {
  offer: { id: string; status: string; expiresAt: string; offeredStartDate?: string | null; offeredRent?: number | null; offeredDeposit?: number | null; offeredNoticePeriodMonths?: number | null };
  isInternalTransfer?: boolean;
}) {
  if (!isOpenOffer(offer)) return null;
  const startDate = contractDateLabel(offer.offeredStartDate);
  const hasTerms = startDate !== "Datum saknas" && typeof offer.offeredRent === "number" &&
    Number.isFinite(offer.offeredRent) && offer.offeredRent >= 0;
  return (
    <div className="mt-4 rounded-xl border border-accent-500/40 bg-accent-500/10 p-4">
      <p className="font-semibold text-stone-900">
        Du har fått ett erbjudande om denna bostad!
      </p>
      <p className="mt-1 text-sm text-stone-600">
        Svara senast <time dateTime={utcTimestampForClient(offer.expiresAt)}>{formatViewingDateTime(offer.expiresAt)}</time> (svensk tid).
        {isInternalTransfer &&
          " Om du accepterar förblir ditt nuvarande avtal aktivt tills det nya avtalet är bindande och flytten kan samordnas säkert."}
      </p>
      {isInternalTransfer && <p className="mt-2 text-sm text-stone-700">Samordna tillträde, utflyttning och eventuell överlappande hyra med uthyraren. <Link href="/mina-sidor/avtal" className="underline">Kontrollera ditt nuvarande avtal</Link> · <Link href="/kontakt" className="underline">Kontakta uthyraren</Link>.</p>}
      {hasTerms && offer.offeredRent != null ? (
        <>
          <dl className="mt-3 grid gap-x-5 gap-y-2 text-sm sm:grid-cols-2">
            <div><dt>Månadshyra</dt><dd className="font-semibold">{formatSek(offer.offeredRent)} kr</dd></div>
            <div><dt>Tillträde</dt><dd className="font-semibold">{startDate}</dd></div>
            {offer.offeredDeposit != null && <div><dt>Deposition</dt><dd className="font-semibold">{formatSek(offer.offeredDeposit)} kr</dd></div>}
            <div><dt>Uppsägningstid</dt><dd className="font-semibold">{offer.offeredNoticePeriodMonths} mån</dd></div>
          </dl>
          <OfferResponseForm offerId={offer.id} idempotencyKey={randomUUID()} />
        </>
      ) : (
        <p className="mt-3 text-sm font-medium">Kontakta uthyraren för ett nytt erbjudande med sparade villkor.</p>
      )}
    </div>
  );
}
