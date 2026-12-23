import { randomUUID } from "node:crypto";
import { EmergencyContact } from "@/components/EmergencyContact";
import { PublicIntakeForm } from "@/components/PublicIntakeForm";
import Link from "next/link";
import { getBranding } from "@/lib/branding";
import { issueIntakeRecoveryProof } from "@/lib/public-intake-recovery";
import { getCurrentUser } from "@/lib/auth";

export const metadata = { title: "Felanmälan" };
export const dynamic = "force-dynamic";

export default async function PublicMaintenancePage() {
  const user = await getCurrentUser();
  const operationId = randomUUID();

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <h1 className="text-2xl font-bold text-stone-900 sm:text-3xl">Felanmälan</h1>
      <p className="mt-2 text-stone-600">
        Är något fel i din bostad, lokal eller fastighet? Beskriv felet i formuläret
        så hjälper vi dig att få det åtgärdat så snart som möjligt.
      </p>
      <p className="mt-3 text-sm text-stone-700">
        <strong>Vid akuta fastighetsfel, vänta inte på svar från formuläret.</strong>{" "}
        <EmergencyContact />
      </p>

      <PublicIntakeForm kind="maintenance" operationId={operationId} recoveryProof={issueIntakeRecoveryProof("maintenance", getBranding().brandSlug, operationId)} />
      <p className="mt-4 text-sm text-stone-600">Behöver du hjälp med formuläret? <Link href="/kontakt#felanmalan" className="min-w-11 inline-flex min-h-11 max-w-full items-center font-medium text-brand-700 underline">Se kontaktvägar för felanmälan</Link>.</p>
      <div className="card mt-4 p-5">
        <h2 className="font-semibold text-stone-900">Gör och följ din felanmälan på Mina sidor</h2>
        <p className="mt-1 text-sm text-stone-600">
          Som hyresgäst kan du också anmäla felet via Mina sidor. Där kan du
          beskriva vad som är fel, bifoga bilder och välja om vi får använda huvudnyckel.
          Du kan sedan följa ärendet tills felet är åtgärdat.
        </p>
        <div className="mt-4">
          {user ? (
            <Link href="/mina-sidor/felanmalan/ny" className="btn-primary">
              Gör felanmälan
            </Link>
          ) : (
            <Link href="/logga-in?next=/mina-sidor/felanmalan/ny" className="btn-primary">
              Logga in och gör felanmälan
            </Link>
          )}
        </div>
      </div>

    </div>
  );
}
