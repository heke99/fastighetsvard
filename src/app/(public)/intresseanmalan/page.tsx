import Link from "next/link";
import { getBranding } from "@/lib/branding";
export const metadata = { title: "Intresseanmälan" };
// Temporary navigation destination for draft preview only. Replace with durable guest
// intake before the feature is released; no false success or claim of queue placement.
export default function Page() {
  const brand = getBranding();
  return <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6"><h1 className="text-3xl font-bold">Intresseanmälan</h1><p className="mt-4 text-stone-600">Berätta gärna vilken bostad du söker. Det publika formuläret är ännu inte tillgängligt. Under tiden kan du kontakta oss via e-post.</p><a className="btn-primary mt-5" href={"mailto:" + brand.supportEmail}>Kontakta uthyrningen</a><Link className="btn-secondary mt-5 ml-2" href="/lediga-bostader">Lediga bostäder</Link></div>;
}
