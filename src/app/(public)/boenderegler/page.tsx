import Link from "next/link";
import { getBranding } from "@/lib/branding";
import { handbookGroups, handbookReviewedOn, handbookSections } from "@/lib/resident-handbook";
import { ResidentHandbook } from "@/components/ResidentHandbook";

export const metadata = {
  title: "Boenderegler – din boendehandbok",
  description: "FaddeBos boendehandbok med råd om trivsel, brandsäkerhet, skötsel, felanmälan, hyra, inflyttning och utflyttning.",
};

export default function Page() {
  const brand = getBranding();
  return <div className="mx-auto max-w-5xl px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
    <header className="rounded-2xl bg-brand-900 p-6 text-white sm:p-10">
      <p className="text-sm font-medium uppercase tracking-wide text-brand-100">För dig som bor hos oss</p>
      <h1 className="mt-3 text-3xl font-bold sm:text-4xl">Boenderegler och praktiska råd</h1>
      <p className="mt-3 max-w-2xl text-base leading-relaxed text-brand-50 sm:text-lg">Välkommen till FaddeBos boendehandbok. Här hittar du råd för ett tryggt, trivsamt boende – från första inflyttningen till den dag du flyttar vidare.</p>
      <p className="mt-4 text-sm text-brand-100">Senast genomgången: <time dateTime={handbookReviewedOn}>30 november 2026</time> · {handbookSections.length} avsnitt</p>
    </header>
    <div className="mt-5 rounded-xl border border-stone-200 bg-white p-5 text-sm leading-relaxed text-stone-700"><h2 className="font-semibold text-stone-900">Vad gäller för din bostad?</h2><p className="mt-2">Här har vi samlat allmänna ordningsregler och praktiska råd för dig som hyr en bostad hos oss. Kontrollera också ditt hyresavtal och anvisningarna i din fastighet. Lokaler kan omfattas av andra avtalsvillkor. Handboken inför inte nya avgifter, bindande tider eller villkor som begränsar tvingande lag.</p></div>
    <section aria-labelledby="urgent-heading" className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-5">
      <h2 id="urgent-heading" className="font-semibold text-stone-900">Akut fel eller fara?</h2>
      <p className="mt-2 text-sm leading-relaxed text-stone-700">Vid brand eller annan omedelbar fara, ring <a className="min-w-11 inline-flex min-h-11 max-w-full items-center font-semibold underline" href="tel:112">112</a>. Vid akuta fastighetsfel: {brand.emergencyPhone ? <a className="min-w-11 inline-flex min-h-11 max-w-full items-center font-semibold underline" href={`tel:${brand.emergencyPhone.href}`}>ring jouren på {brand.emergencyPhone.display}</a> : "använd jouruppgifterna som finns i din fastighet."} Vänta inte på svar från ett formulär om skadan behöver åtgärdas omedelbart.</p>
      <div className="mt-4 flex flex-wrap gap-3"><Link className="btn-primary" href="/felanmalan">Gör en felanmälan</Link><Link className="btn-secondary" href="/kontakt">Kontaktuppgifter</Link></div>
    </section>
    <ResidentHandbook groups={handbookGroups} sections={handbookSections}/>
    <section className="mt-10 rounded-2xl bg-brand-50 p-6 sm:p-8" aria-labelledby="contact-heading"><h2 id="contact-heading" className="text-xl font-bold text-brand-900">Har du frågor om ditt boende?</h2><p className="mt-2 text-stone-700">Kontakta oss på <a className="font-semibold text-brand-800 underline break-all" href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a>{brand.phone && <> eller <a className="font-semibold text-brand-800 underline" href={`tel:${brand.phone.href}`}>{brand.phone.display}</a></>}. Vanliga fel kan du anmäla direkt utan konto. Om du redan är hyresgäst kan du även använda Mina sidor.</p><div className="mt-5 flex flex-wrap gap-3"><Link className="btn-primary" href="/mina-sidor">Mina sidor</Link><Link className="btn-secondary" href="/felanmalan">Felanmälan</Link><Link className="btn-secondary" href="/kontakt">Kontakta oss</Link></div></section>
    <section className="mt-8 text-sm text-stone-600" aria-labelledby="sources-heading"><h2 id="sources-heading" className="font-semibold text-stone-900">Läs mer hos officiella och oberoende källor</h2><ul className="mt-3 space-y-2 list-disc pl-5">
      <li><a className="underline" href="https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/jordabalk-1970994_sfs-1970-994/">Jordabalken, 12 kap. – hyreslagen</a></li>
      <li><a className="underline" href="https://www.domstol.se/amnen/hyra-bostadsratt-och-arrende/hyra-av-bostad-och-lokal/hyra-i-andra-hand/hyra-ut-bostad-i-andra-hand/">Sveriges Domstolar – andrahandsuthyrning</a></li>
      <li><a className="underline" href="https://www.domstol.se/domstolsverket/amnen/hyra-bostadsratt-och-arrende/hyra-av-bostad-och-lokal/avtal-hyrestid-och-uppsagning/hyra-av-bostad/avtal-och-uppsagningstid/">Sveriges Domstolar – hyresavtal och uppsägning</a></li>
      <li><a className="underline" href="https://www.mcf.se/sv/rad-till-privatpersoner/brandsakerhet/brandsakerhet-i-hemmet/brandsakerhet-i-trapphus/">Myndigheten för civilt försvar – brandsäkerhet i trapphus</a></li>
      <li><a className="underline" href="https://www.mcf.se/sv/rad-till-privatpersoner/brandsakerhet/brandsakerhet-i-hemmet/brandskyddsutrustning-i-hemmet/brandvarnare/">Myndigheten för civilt försvar – brandvarnare</a></li>
      <li><a className="underline" href="https://www.skatteverket.se/privat/folkbokforing/flytta/flyttanmalan.4.76a43be412206334b89800018531.html">Skatteverket – flyttanmälan</a></li>
      <li><a className="underline" href="https://www.hyresgastforeningen.se/stod-och-rad/avtal-och-juridik/maste-hyresvarden-skicka-en-hyresavi/">Hyresgästföreningen – hyresavi och betalning</a></li>
      <li><a className="underline" href="https://www.hyresgastforeningen.se/stod-och-rad/storning/far-man-grilla-pa-balkongen/">Hyresgästföreningen – grillning</a></li>
    </ul></section>
  </div>;
}
