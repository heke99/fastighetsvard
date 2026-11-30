import Link from "next/link";
export const metadata = { title: "Boenderegler" };
export default function Page() {
  return <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6"><h1 className="text-3xl font-bold">Boenderegler och praktiska råd</h1><p className="mt-4 text-stone-600">Här finns allmänna råd för ett trivsamt boende. Regler och tider som gäller för just din fastighet finns i ditt hyresavtal och fastighetens information.</p>
  <div className="mt-6 space-y-4">{[
    ["Hänsyn till grannar", "Visa hänsyn till andra boende och anpassa ljudnivån."],
    ["Gemensamma utrymmen", "Håll gemensamma ytor fria och lämna dem i gott skick."],
    ["Tvättstuga", "Följ bokningssystemet och städinstruktionerna i din fastighet."],
    ["Avfall och återvinning", "Sortera avfall enligt anvisningarna på plats."],
    ["Ventilation och skötsel", "Håll ventiler fria och kontakta förvaltningen om något inte fungerar."],
  ].map(([title, description]) => <section key={title} className="card p-5"><h2 className="font-semibold">{title}</h2><p className="mt-2 text-stone-600">{description}</p></section>)}</div><div className="mt-6 flex flex-wrap gap-3"><Link className="btn-primary" href="/felanmalan">Felanmälan</Link><Link className="btn-secondary" href="/kontakt">Kontakta oss</Link></div></main>;
}
