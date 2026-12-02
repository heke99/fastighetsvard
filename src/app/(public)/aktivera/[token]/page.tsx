import { redirect } from "next/navigation";
import { sha256 } from "@/lib/crypto";
import { getInvitationPreview } from "@/lib/repositories/account-lookups";
import { ActivateForm } from "./ActivateForm";
import { getBranding } from "@/lib/branding";

export const metadata = { title: "Aktivera konto" };
export const dynamic = "force-dynamic";

export default async function ActivatePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const brand = getBranding();
  const invitation = await getInvitationPreview(sha256(token));
  if (invitation?.acceptedAt) redirect("/logga-in?aktiverat=1");
  const valid = invitation?.firstName && invitation.expiresAt;

  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:px-6">
      <h1 className="text-2xl font-bold text-stone-900">Aktivera ditt konto</h1>
      {valid ? (
        <>
          <p className="mt-1 text-stone-500">
            Hej {invitation.firstName}! Välj ett lösenord för att aktivera
            ditt konto på Mina sidor. Här ser du sedan ditt avtal, dina fakturor och
            kan göra felanmälningar.
          </p>
          <ActivateForm token={token} />
        </>
      ) : (
        <div role="alert" className="card mt-6 p-6 text-sm text-stone-700">
          <p className="font-semibold text-red-700">Inbjudan är ogiltig eller har gått ut.</p>
          <p className="mt-2">
            Kontakta oss på{" "}
            <a href={`mailto:${brand.supportEmail}`} className="text-brand-700 underline">
              {brand.supportEmail}
            </a>{" "}
            så skickar vi en ny inbjudan.
          </p>
        </div>
      )}
    </div>
  );
}
