import Link from "next/link";
export default function ListingUnavailable() {
  return <div className="mx-auto max-w-2xl space-y-4 px-4 py-12"><h1 className="text-2xl font-bold">Annonsen är inte tillgänglig</h1><p className="text-stone-600">Den kan ha avslutats, avpublicerats eller flyttats. Du kan fortsätta söka bland aktuella objekt. En redan skickad ansökan finns under Mina ansökningar.</p><div className="flex flex-wrap gap-3"><Link href="/lediga-bostader" className="btn-primary">Visa lediga bostäder</Link><Link href="/mina-sidor/ansokningar" className="btn-secondary">Mina ansökningar</Link></div></div>;
}
