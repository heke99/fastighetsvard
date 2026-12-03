import { randomUUID } from "node:crypto";
import { PublicIntakeForm } from "@/components/PublicIntakeForm";
import { getPublicListingBySlug } from "@/lib/repositories/public-catalog";
import { getBranding } from "@/lib/branding";
import { issueIntakeRecoveryProof } from "@/lib/public-intake-recovery";
export const metadata = { title: "Intresseanmälan" };
export const dynamic = "force-dynamic";
export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const {objekt}=await searchParams;
  const requestedListing = typeof objekt === "string" && objekt.length <= 200 ? objekt : "";
  const listing = requestedListing ? await getPublicListingBySlug(requestedListing) : null;
  const selected=listing?.category==="RENTAL"?listing:null;
  const operationId = randomUUID();
  const recoveryProof = issueIntakeRecoveryProof("interest", getBranding().brandSlug, operationId);
  return <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6"><h1 className="text-3xl font-bold">Intresseanmälan</h1><p className="mt-4 text-stone-600">Berätta var och hur du vill bo. Då kan vi kontakta dig när vi har en bostad som passar dina önskemål.</p><PublicIntakeForm key={requestedListing} kind="interest" operationId={operationId} recoveryProof={recoveryProof} recoveryContext={requestedListing} listingSlug={selected?String(selected.slug):""} listingTitle={selected?String(selected.title):""}/></div>;
}
