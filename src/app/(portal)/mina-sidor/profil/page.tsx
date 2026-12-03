import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getMyProfile } from "@/lib/repositories/portal-records";
import { ProfileForm, DataExportButton } from "./forms";
import { EmailChangeForm } from "./EmailChangeForm";
import { OptionalNotificationsForm } from "./OptionalNotificationsForm";
import { getBranding } from "@/lib/branding";

export const metadata = { title: "Min profil" };

export default async function ProfilePage() {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user) redirect("/logga-in");
  const brand = getBranding();

  const person = user.personId
    ? await getMyProfile(user.personId)
    : null;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-stone-900">Min profil</h1>
        <p className="mt-1 text-stone-500">Kontaktuppgifter och kontoinställningar.</p>
      </header>

      <ProfileForm
        initial={{
          firstName: person?.firstName ?? "",
          lastName: person?.lastName ?? "",
          email: person?.email ?? user.email,
          phone: person?.phone ?? "",
          address: person?.address ?? "",
          postalCode: person?.postalCode ?? "",
          city: person?.city ?? "",
        }}
      />

      <EmailChangeForm currentEmail={user.email} />
      <OptionalNotificationsForm initialEnabled={person?.optionalNotificationsEnabled ?? true} />

      <section aria-labelledby="gdpr" className="card p-5">
        <h2 id="gdpr" className="font-semibold text-stone-900">Dina uppgifter (GDPR)</h2>
        <p className="mt-1 text-sm text-stone-600">
          Ladda ner ett utdrag med profiluppgifter, ansökningshistorik, avtal, fakturor,
          felanmälningar, meddelanden, notiser, favoriter, bevakningar och dokumentuppgifter.
          Kontakta oss om du vill begära ett fullständigt registerutdrag.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <DataExportButton />
          <a href="/api/auth/gdpr-export" className="btn-secondary" download>Ladda ner maskinläsbar JSON</a>
          <a href={`mailto:${brand.privacyEmail}?subject=Begäran om rättelse eller radering`} className="btn-secondary">
            Begär registerutdrag, rättelse eller radering
          </a>
        </div>
      </section>
    </div>
  );
}
