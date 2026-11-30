import { utcTimestampForClient } from "@/lib/utc-timestamp";
/** Only the intended person's unexpired, unanswered offer is actionable. */
export function isOpenOffer(offer: { status?: string; expiresAt: string }, now = Date.now()) {
  const expiry = utcTimestampForClient(offer.expiresAt);
  return offer.status === "SENT" && expiry !== undefined && Date.parse(expiry) > now;
}
