import Link from "next/link";
import { getBranding } from "@/lib/branding";

export const metadata = { title: "Kontakt" };

export default function ContactPage() {
  const brand = getBranding();
  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <h1 className="text-2xl font-bold text-stone-900 sm:text-3xl">Kontakta oss</h1>
      <p className="mt-2 text-stone-600">
        Vi hjälper dig med frågor om lediga objekt, ditt hyresförhållande, fakturor
        och felanmälningar.
      </p>
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <div className="card p-5">
          <h2 className="font-semibold text-stone-900">Kundtjänst</h2>
          <p className="mt-1 text-sm text-stone-600">Vardagar 08–11</p>
          {brand.phone && <p className="mt-2 text-sm">
            <a href={`tel:${brand.phone.href}`} className="inline-flex min-h-11 items-center font-medium text-brand-700">{brand.phone.display}</a>
          </p>}
          <p className="text-sm">
            <a href={`mailto:${brand.supportEmail}`} className="inline-flex min-h-11 items-center font-medium text-brand-700">{brand.supportEmail}</a>
          </p>
        </div>
        {brand.emergencyPhone && <div className="card p-5">
          <h2 className="font-semibold text-stone-900">Jour – akuta fel</h2>
          <p className="mt-1 text-sm text-stone-600">Dygnet runt</p>
          <p className="mt-2 text-sm">
            <a href={`tel:${brand.emergencyPhone.href}`} className="inline-flex min-h-11 items-center font-medium text-brand-700">{brand.emergencyPhone.display}</a>
          </p>
        </div>}
        <div className="card p-5">
          <h2 className="font-semibold text-stone-900">Uthyrning</h2>
          <p className="mt-2 text-sm text-stone-600">Söker du en bostad eller lokal? Se vårt lediga utbud eller berätta vad du söker.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/intresseanmalan" className="btn-primary min-h-11">Gör en intresseanmälan</Link>
            <Link href="/lediga-bostader" className="btn-secondary min-h-11">Lediga bostäder</Link>
            <Link href="/lokaler" className="btn-secondary min-h-11">Lediga lokaler</Link>
          </div>
          <p className="mt-2 text-sm">
            <a href={`mailto:${brand.leasingEmail}`} className="inline-flex min-h-11 items-center font-medium text-brand-700">{brand.leasingEmail}</a>
          </p>
        </div>
        <div className="card p-5">
          <h2 className="font-semibold text-stone-900">Felanmälan</h2>
          <p className="mt-2 text-sm text-stone-600">Anmäl fel i din bostad, lokal eller fastighet direkt på webbplatsen. Du behöver inte ha ett konto.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/felanmalan" className="btn-primary min-h-11">Gör en felanmälan</Link>
            <Link href="/boenderegler" className="btn-secondary min-h-11">Boenderegler</Link>
          </div>
          <p className="mt-2 text-sm">
            <a href={`mailto:${brand.faultReportEmail}`} className="inline-flex min-h-11 items-center break-all font-medium text-brand-700">{brand.faultReportEmail}</a>
          </p>
          <p className="mt-1 text-sm text-stone-600">Vid akuta fastighetsfel, använd jouruppgifterna för din fastighet. Vid omedelbar fara, ring <a href="tel:112" className="font-semibold underline">112</a>.</p>
        </div>
        <div className="card p-5">
          <h2 className="font-semibold text-stone-900">Besöksadress</h2>
          <address className="mt-2 text-sm not-italic text-stone-600">
            {brand.legalName}<br />
            {brand.postalAddress}
          </address>
        </div>
      </div>
    </div>
  );
}
