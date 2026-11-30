import Link from "next/link";
import { EmergencyContact } from "@/components/EmergencyContact";
import type { ReactNode } from "react";

export const dynamic = "force-dynamic";
export const metadata = { title: "Vanliga frågor" };

const faqs: { q: string; a: ReactNode }[] = [
  {
    q: "Hur ansöker jag om en lägenhet?",
    a: <>Se <Link href="/lediga-bostader" className="font-medium text-brand-700 underline">lediga bostäder</Link>, öppna annonsen och skapa ett konto för att skicka en formell ansökan. Du kan följa ansökan på Mina sidor.</>,
  },
  {
    q: "Kan jag anmäla intresse utan konto?",
    a: <>Ja, fyll i vår <Link href="/intresseanmalan" className="font-medium text-brand-700 underline">intresseanmälan</Link>. Berätta vad du söker. Det är inte en reservation eller en formell ansökan om en specifik bostad.</>,
  },
  {
    q: "Kan jag söka ny lägenhet fast jag redan hyr hos er?",
    a: "Ja. Du använder samma konto och kan ansöka precis som vanligt. Markera gärna ansökan som intern omflyttning så samordnar vi uppsägningen av ditt nuvarande avtal med inflyttningen i det nya.",
  },
  {
    q: "Var hittar jag mina fakturor?",
    a: "Under Mina sidor → Mina fakturor. Fakturorna hämtas från vårt ekonomisystem och visar OCR, förfallodatum, belopp och betalningsstatus.",
  },
  {
    q: "Hur säger jag upp mitt avtal?",
    a: "Logga in på Mina sidor, öppna ditt avtal och välj Säg upp avtal. Systemet visar din uppsägningstid och räknar ut tidigaste möjliga slutdatum.",
  },
  {
    q: "Hur gör jag en felanmälan?",
    a: <>Använd vårt <Link href="/felanmalan" className="font-medium text-brand-700 underline">felanmälningsformulär</Link> utan konto eller anmäl via Mina sidor för att följa ärendet där. Vid akuta fel, vänta inte på formulärsvar. <EmergencyContact /></>,
  },
  {
    q: "Var hittar jag boendereglerna?",
    a: <>I vår <Link href="/boenderegler" className="font-medium text-brand-700 underline">boendehandbok</Link> finns råd om trivsel, brandsäkerhet, skötsel, hyra, inflyttning och utflyttning.</>,
  },
  {
    q: "Vad krävs för att bli godkänd som hyresgäst?",
    a: "Vi gör en samlad bedömning av inkomst, referenser och eventuella betalningsanmärkningar. Krav kan variera per objekt och framgår i annonsens kravprofil.",
  },
  {
    q: "Hur behandlar ni mina personuppgifter?",
    a: <>Vi behandlar personuppgifter enligt GDPR. Du kan kontakta oss även utan konto för frågor om registerutdrag, rättelse och radering där det är tillämpligt. Läs vår <Link href="/integritetspolicy" className="font-medium text-brand-700 underline">integritetspolicy</Link> för detaljer.</>,
  },
];

export default function FaqPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <h1 className="text-2xl font-bold text-stone-900 sm:text-3xl">Vanliga frågor</h1>
      <dl className="mt-8 space-y-4">
        {faqs.map((f) => (
          <div key={f.q} className="card p-5">
            <dt className="font-semibold text-stone-900">{f.q}</dt>
            <dd className="mt-1.5 text-sm leading-relaxed text-stone-600">{f.a}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-6"><Link href="/kontakt" className="btn-primary">Kontakta oss</Link></div>
    </div>
  );
}
