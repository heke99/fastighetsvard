import Link from "next/link";
import { getBranding } from "@/lib/branding";

export const metadata = {
  title: "Bekräfta adressbytet",
  robots: { index: false, follow: false },
};

export default function EmailChangePendingPage() {
  const { supportEmail } = getBranding();
  return (
    <div className="mx-auto max-w-lg px-4 py-12 sm:px-6">
      <h1 className="text-2xl font-bold text-stone-900">Bekräfta din andra e-postadress</h1>
      <p role="status" className="mt-5 rounded-lg bg-brand-50 p-4 text-brand-800">
        Du har bekräftat den första länken. Öppna bekräftelsemejlet i din andra inkorg för att slutföra bytet av e-postadress.
      </p>
      <p className="mt-5 leading-relaxed text-stone-700">
        FaddeBo skickar en länk till den nuvarande och en till den nya mejladressen.
        Båda behöver bekräftas. Din nuvarande mejladress gäller tills bytet är klart.
      </p>
      <p className="mt-4 leading-relaxed text-stone-700">
        Kontrollera även skräpposten. Om du saknar mejlet eller inte begärde ändringen kan du kontakta{" "}
        <a href={`mailto:${supportEmail}`} className="font-medium text-brand-700 underline">{supportEmail}</a>.
      </p>
      <Link href="/logga-in" className="mt-6 inline-flex min-h-11 items-center rounded-lg bg-brand-700 px-5 py-3 font-semibold text-white hover:bg-brand-800">
        Till inloggningen
      </Link>
    </div>
  );
}
