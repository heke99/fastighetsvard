import Link from "next/link";
import { getBranding } from "@/lib/branding";
import { Logo } from "./Logo";

export function SiteFooter() {
  const brand = getBranding();
  return (
    <footer className="mt-auto border-t border-stone-200 bg-brand-950 text-stone-300 [overflow-wrap:anywhere]">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-4">
        <div>
          <Logo variant="light" />
          <p className="mt-4 text-sm leading-relaxed">{brand.description}</p>
        </div>
        <nav aria-label="Bostäder">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-white">Utbud</h2>
          <ul className="space-y-2 text-sm">
            <li><Link className="inline-flex min-h-11 min-w-11 max-w-full items-center hover:text-white" href="/lediga-bostader">Lediga bostäder</Link></li>
            <li><Link className="inline-flex min-h-11 min-w-11 max-w-full items-center hover:text-white" href="/lokaler">Lediga lokaler</Link></li>
            <li><Link className="inline-flex min-h-11 min-w-11 max-w-full items-center hover:text-white" href="/vara-fastigheter">Våra fastigheter</Link></li>
          </ul>
        </nav>
        <nav aria-label="För hyresgäster">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-white">För hyresgäster</h2>
          <ul className="space-y-2 text-sm">
            <li><Link className="inline-flex min-h-11 min-w-11 max-w-full items-center hover:text-white" href="/mina-sidor">{brand.portalName}</Link></li>
            <li><Link className="inline-flex min-h-11 min-w-11 max-w-full items-center hover:text-white" href="/boenderegler">Boenderegler</Link></li>
            <li><Link className="inline-flex min-h-11 min-w-11 max-w-full items-center hover:text-white" href="/intresseanmalan">Intresseanmälan</Link></li>
            <li><Link className="inline-flex min-h-11 min-w-11 max-w-full items-center hover:text-white" href="/felanmalan">Felanmälan</Link></li>
            <li><Link className="inline-flex min-h-11 min-w-11 max-w-full items-center hover:text-white" href="/vanliga-fragor">Vanliga frågor</Link></li>
            <li><Link className="inline-flex min-h-11 min-w-11 max-w-full items-center hover:text-white" href="/kontakt">Kontakt</Link></li>
          </ul>
        </nav>
        <div>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-white">Kontakt</h2>
          <address className="not-italic">
            <ul className="space-y-2 text-sm">
              <li>{brand.legalName}</li>
              <li>{brand.postalAddress}</li>
              {brand.phone && <li><a className="inline-flex min-h-11 min-w-11 max-w-full items-center hover:text-white" href={`tel:${brand.phone.href}`}>{brand.phone.display}</a></li>}
              <li><a className="inline-flex min-h-11 min-w-11 max-w-full items-center hover:text-white" href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a></li>
              {brand.emergencyPhone && <li className="pt-2 text-xs text-stone-400">
                Akuta fel utanför kontorstid:{" "}
                <a className="inline-flex min-h-11 min-w-11 max-w-full items-center underline hover:text-white" href={`tel:${brand.emergencyPhone.href}`}>{brand.emergencyPhone.display}</a>
              </li>}
            </ul>
          </address>
        </div>
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-7xl flex-col flex-wrap gap-2 px-4 py-4 text-xs text-stone-400 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>© {new Date().getFullYear()} {brand.legalName}. Org.nr {brand.organizationNumber}. Alla rättigheter förbehållna.</p>
          <div className="flex min-w-0 flex-wrap gap-4">
            <Link className="inline-flex min-h-11 min-w-11 max-w-full items-center hover:text-white" href="/integritetspolicy">Integritetspolicy</Link>
            <Link className="inline-flex min-h-11 min-w-11 max-w-full items-center hover:text-white" href="/tillganglighet">Tillgänglighet</Link>
            <Link className="inline-flex min-h-11 min-w-11 max-w-full items-center hover:text-white" href="/bildkallor">Bildkällor</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
