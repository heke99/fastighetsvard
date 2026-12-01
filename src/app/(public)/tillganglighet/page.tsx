import { getBranding } from "@/lib/branding";

export const metadata = { title: "Tillgänglighet" };

export default function AccessibilityPage() {
  const branding = getBranding();

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <h1 className="break-words text-2xl font-bold text-stone-900 sm:text-3xl">Tillgänglighetsredogörelse</h1>
      <div className="mt-6 space-y-4 text-sm leading-relaxed text-stone-700">
        <p>
          {branding.brandName} strävar efter att denna webbplats ska kunna användas av
          alla, oavsett funktionsförmåga. Målet är att uppfylla WCAG 2.2 nivå AA.
        </p>
        <p>Webbplatsen är byggd med:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>Fullständig tangentbordsnavigering med synliga fokusmarkeringar.</li>
          <li>En tydlig sidstruktur med rubriker, navigeringsområden och beskrivande länktexter.</li>
          <li>Stöd för skärmläsare i menyer, dialogrutor och formulär.</li>
          <li>Tydliga felmeddelanden vid de fält som behöver rättas.</li>
          <li>Tillräckliga färgkontraster och en layout som anpassas till mobil och surfplatta.</li>
        </ul>
        <p>
          Upptäcker du brister i tillgängligheten? Kontakta oss på{" "}
          <a href={`mailto:${branding.supportEmail}`} className="text-brand-700 underline">
            {branding.supportEmail}
          </a>{" "}
          så åtgärdar vi dem.
        </p>
      </div>
    </div>
  );
}
