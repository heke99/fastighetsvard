import Link from "next/link";
export default function NotFoundPage() {
  return <main id="huvudinnehall" className="mx-auto my-12 max-w-xl space-y-4 px-5">
    <h1 className="text-2xl font-bold">Sidan kunde inte hittas</h1>
    <p className="text-stone-600">Länken kan vara inaktuell eller sidan kan kräva annan åtkomst. Kontrollera adressen eller gå till startsidan.</p>
    <Link href="/" className="btn-primary">Till startsidan</Link>
  </main>;
}
