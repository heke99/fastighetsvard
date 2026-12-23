import Link from "next/link";
import { EmergencyContact } from "@/components/EmergencyContact";
import type { ReactNode } from "react";

export const dynamic = "force-dynamic";
export const metadata = { title: "Vanliga frågor" };

const faqs: { q: string; a: ReactNode }[] = [
  {
    q: "Hur ansöker jag om en lägenhet?",
    a: <>Se <Link href="/lediga-bostader" className="min-w-11 inline-flex min-h-11 max-w-full items-center font-medium text-brand-700 underline">lediga bostäder</Link>, öppna annonsen för den bostad du är intresserad av och skapa ett konto för att skicka din ansökan. Sedan kan du följa ansökan på Mina sidor.</>,
  },
  {
    q: "Kan jag anmäla intresse utan konto?",
    a: <>Ja, fyll i vår <Link href="/intresseanmalan" className="min-w-11 inline-flex min-h-11 max-w-full items-center font-medium text-brand-700 underline">intresseanmälan</Link>. Berätta vilken bostad du söker. En intresseanmälan är inte en reservation eller en ansökan om en viss bostad.</>,
  },
  {
    q: "Kan jag söka ny lägenhet fast jag redan hyr hos er?",
    a: "Ja. Du använder samma konto och kan ansöka precis som vanligt. Markera gärna ansökan som intern omflyttning så samordnar vi uppsägningen av ditt nuvarande avtal med inflyttningen i det nya.",
  },
  {
    q: "Var hittar jag mina fakturor?",
    a: "Logga in på Mina sidor och välj Mina fakturor. Där visas de fakturor som finns tillgängliga från vårt ekonomisystem, med OCR-nummer, förfallodatum, belopp och betalningsstatus.",
  },
  {
    q: "Hur säger jag upp mitt avtal?",
    a: "Logga in på Mina sidor, öppna ditt avtal och välj Säg upp avtal. Där ser du din uppsägningstid och det tidigaste möjliga slutdatumet, som beräknas automatiskt.",
  },
  {
    q: "Hur gör jag en felanmälan?",
    a: <>Använd vårt <Link href="/felanmalan" className="min-w-11 inline-flex min-h-11 max-w-full items-center font-medium text-brand-700 underline">felanmälningsformulär</Link> utan konto eller anmäl via Mina sidor för att följa ärendet där. Vid akuta fel ska du inte vänta på svar från formuläret. <EmergencyContact /></>,
  },
  {
    q: "Var hittar jag boendereglerna?",
    a: <>I vår <Link href="/boenderegler" className="min-w-11 inline-flex min-h-11 max-w-full items-center font-medium text-brand-700 underline">boendehandbok</Link> finns råd om trivsel, brandsäkerhet, skötsel, hyra, inflyttning och utflyttning.</>,
  },
  {
    q: "Vad krävs för att bli godkänd som hyresgäst?",
    a: "Vi gör en samlad bedömning av inkomst, referenser och eventuella betalningsanmärkningar. Kraven kan variera mellan olika bostäder och lokaler. Du ser vad som gäller i annonsen.",
  },
  {
    q: "Hur behandlar ni mina personuppgifter?",
    a: <>Vi behandlar personuppgifter enligt GDPR. Du kan kontakta oss även utan konto för frågor om registerutdrag, rättelse och radering där det är tillämpligt. Läs vår <Link href="/integritetspolicy" className="min-w-11 inline-flex min-h-11 max-w-full items-center font-medium text-brand-700 underline">integritetspolicy</Link> för detaljer.</>,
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
