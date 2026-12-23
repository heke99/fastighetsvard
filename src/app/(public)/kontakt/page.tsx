import Link from "next/link";
import { getBranding } from "@/lib/branding";
import { EmergencyContact } from "@/components/EmergencyContact";

export const metadata = { title: "Kontakt", description: "Kontakta FaddeBo för uthyrning, felanmälan, hyresfrågor och praktisk hjälp med ditt boende." };

export default function ContactPage() {
  const brand = getBranding();
  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
      <header className="rounded-2xl bg-brand-900 p-6 text-white sm:p-10">
        <p className="text-sm font-medium text-brand-100">Vi hjälper dig</p>
        <h1 className="mt-2 text-3xl font-bold sm:text-4xl">Kontakta oss</h1>
        <p className="mt-3 max-w-2xl leading-relaxed text-brand-50">Vill du hyra hos oss, anmäla ett fel eller få hjälp med en fråga om ditt boende? Här hittar du våra kontaktuppgifter och formulär.</p>
      </header>

      <section aria-labelledby="contact-urgent" className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-5">
        <h2 id="contact-urgent" className="font-semibold text-stone-900">Akuta fel och nödsituationer</h2>
        <p className="mt-2 text-sm leading-relaxed text-stone-700">Vid brand eller annan omedelbar fara, ring <a href="tel:112" className="min-w-11 inline-flex min-h-11 items-center font-semibold underline">112</a>. Vid akuta fastighetsfel, till exempel en större vattenläcka, ska du inte vänta på svar från ett formulär eller mejl.</p>
        <p className="text-sm text-stone-700"><EmergencyContact /></p>
        {brand.phone && <p className="text-sm text-stone-700">Kundtjänst under ordinarie öppettider: <a href={`tel:${brand.phone.href}`} className="inline-flex min-h-11 items-center font-semibold text-brand-700 underline">{brand.phone.display}</a>.</p>}
      </section>

      <div className="mt-8 grid items-stretch gap-4 sm:grid-cols-2" aria-label="Välj kontaktväg">
        <section id="uthyrning" aria-labelledby="leasing-heading" className="card flex min-w-0 scroll-mt-28 flex-col p-5 sm:p-6">
          <h2 id="leasing-heading" className="text-xl font-bold text-stone-900">Uthyrning</h2>
          <p className="mt-2 flex-1 text-sm leading-relaxed text-stone-600">Berätta vilken bostad du söker genom att lämna en intresseanmälan. Du behöver inte skapa ett konto. Söker du en lokal kan du se våra lediga lokaler eller kontakta uthyrningen. En intresseanmälan är inte en bindande ansökan.</p>
          <div className="mt-5 flex flex-col gap-2">
            <Link href="/intresseanmalan" className="btn-primary min-h-11 w-full justify-center text-center">Gör en intresseanmälan</Link>
            <Link href="/lediga-bostader" className="btn-secondary min-h-11 w-full justify-center text-center">Lediga bostäder</Link>
            <Link href="/lokaler" className="btn-secondary min-h-11 w-full justify-center text-center">Lediga lokaler</Link>
          </div>
          <a href={`mailto:${brand.leasingEmail}`} className="mt-3 inline-flex min-h-11 items-center break-all font-medium text-brand-700 underline">{brand.leasingEmail}</a>
        </section>

        <section id="felanmalan" aria-labelledby="maintenance-heading" className="card flex min-w-0 scroll-mt-28 flex-col p-5 sm:p-6">
          <h2 id="maintenance-heading" className="text-xl font-bold text-stone-900">Felanmälan</h2>
          <p className="mt-2 flex-1 text-sm leading-relaxed text-stone-600">Berätta för oss om något är fel i din bostad, lokal eller fastighet. Formuläret kan användas utan konto. Har du anmält felet via Mina sidor kan du följa ditt ärende där.</p>
          <div className="mt-5 flex flex-col gap-2">
            <Link href="/felanmalan" className="btn-primary min-h-11 w-full justify-center text-center">Gör en felanmälan</Link>
            <Link href="/mina-sidor/felanmalan" className="btn-secondary min-h-11 w-full justify-center text-center">Mina felanmälningar</Link>
            <Link href="/boenderegler" className="btn-secondary min-h-11 w-full justify-center text-center">Boenderegler och råd</Link>
          </div>
          <a href={`mailto:${brand.faultReportEmail}`} className="mt-3 inline-flex min-h-11 items-center break-all font-medium text-brand-700 underline">{brand.faultReportEmail}</a>
        </section>

        <section id="kundtjanst" aria-labelledby="support-heading" className="card min-w-0 scroll-mt-28 p-5 sm:p-6">
          <h2 id="support-heading" className="text-xl font-bold text-stone-900">Kundtjänst</h2>
          <p className="mt-2 text-sm text-stone-600">Kontakta oss om du har frågor om hyran, en faktura, ditt avtal eller annat som rör ditt boende.</p>
          <p className="mt-3 text-sm font-medium text-stone-700">Vardagar 08–11</p>
          {brand.phone && <p className="text-sm"><a href={`tel:${brand.phone.href}`} className="inline-flex min-h-11 items-center font-medium text-brand-700 underline">{brand.phone.display}</a></p>}
          <p className="text-sm"><a href={`mailto:${brand.supportEmail}`} className="inline-flex min-h-11 items-center break-all font-medium text-brand-700 underline">{brand.supportEmail}</a></p>
          <div className="mt-3 flex flex-col gap-2">
            <Link href="/mina-sidor" className="btn-secondary min-h-11 w-full justify-center text-center">Mina sidor</Link>
            <Link href="/vanliga-fragor" className="btn-secondary min-h-11 w-full justify-center text-center">Vanliga frågor</Link>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-stone-600">Skicka inte personnummer, lösenord eller känsliga uppgifter med vanlig e-post.</p>
        </section>

        <section aria-labelledby="address-heading" className="card min-w-0 p-5 sm:p-6">
          <h2 id="address-heading" className="text-xl font-bold text-stone-900">Adress och företagsuppgifter</h2>
          <address className="mt-3 space-y-1 break-words text-sm not-italic leading-relaxed text-stone-700">
            <p className="font-semibold">{brand.brandName}</p>
            <p>{brand.legalName}</p><p>{brand.postalAddress}</p>
            <p>Org.nr {brand.organizationNumber}</p>
          </address>
          <p className="mt-4 text-sm text-stone-600">Hör av dig innan du besöker oss.</p>
          <Link href="/vara-fastigheter" className="mt-4 inline-flex min-h-11 items-center font-semibold text-brand-700 underline">Se våra fastigheter</Link>
        </section>
      </div>
      <p className="mt-6 text-sm text-stone-600">Vill du veta hur vi hanterar dina kontaktuppgifter? Läs vår <Link href="/integritetspolicy" className="inline-flex min-h-11 items-center font-medium text-brand-700 underline">integritetspolicy</Link>.</p>
    </div>
  );
}
