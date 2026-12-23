import { getPersonRoleLabels } from "@/lib/permissions";
import { Suspense } from "react";
import { PageLoading } from "@/components/ui/PageFeedback";
import { formatViewingDateTime } from "@/lib/viewing-time";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { formatInvoiceAmount, invoiceBalance } from "@/lib/invoice-money";
import { getMySigningStatuses } from "@/lib/repositories/portal-signing-status";
import { getCurrentActiveTenancy } from "@/lib/repositories/public-catalog";
import { getMyInboxUnreadCounts, listMyInboxPage } from "@/lib/repositories/portal-inbox";
import { MaintenanceStatusBadge } from "@/components/StatusBadges";
import { EmergencyContact } from "@/components/EmergencyContact";
import { getBranding } from "@/lib/branding";
import { isOpenOffer } from "@/lib/offer-availability";
import {
  getMyPortalSummary,
  listMyApplications,
  listMyContracts,
  listMyUpcomingViewings,
} from "@/lib/repositories/portal-records";

export const metadata = { title: "Mina sidor" };

async function getOverviewContracts(personId: string) {
  const contracts = await listMyContracts({ statuses: ["ACTIVE", "SENT_FOR_SIGNING", "PARTIALLY_SIGNED"] });
  const activeContracts = contracts.filter(contract => contract.status === "ACTIVE" && contract.isCurrentTenancy);
  const unsignedContracts = contracts.filter(contract =>
    ["SENT_FOR_SIGNING", "PARTIALLY_SIGNED"].includes(contract.status) &&
    contract.parties?.some((party: { personId: string; signedAt?: string | null; requiredSignature?: boolean }) =>
      party.personId === personId && !party.signedAt && party.requiredSignature !== false));
  const sources = await getMySigningStatuses(unsignedContracts.map(contract => contract.id));
  const unsignedForPerson = unsignedContracts.filter(contract => sources.get(contract.id)?.canSign === true);
  return { activeContracts, unsignedForPerson };
}

export default async function PortalOverviewPage() {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.personId) redirect("/logga-in?next=/mina-sidor");
  const tenancyPromise = getCurrentActiveTenancy();
  return (
    <div className="space-y-6">
      <Suspense fallback={<p role="status">Hämtar genvägar …</p>}>
        <OverviewActions firstName={user.person?.firstName ?? ""} tenancyPromise={tenancyPromise} roles={user.person?.roles ?? []} />
      </Suspense>
      <Suspense fallback={<PageLoading />}>
        <OverviewDetails personId={user.personId} organizationId={user.organizationId} tenancyPromise={tenancyPromise} />
      </Suspense>
    </div>
  );
}

type TenancyPromise = ReturnType<typeof getCurrentActiveTenancy>;

async function OverviewActions({ firstName, tenancyPromise, roles }: { firstName: string; tenancyPromise: TenancyPromise; roles: string[] }) {
  const [tenancy, { messages: unreadMessages }] = await Promise.all([tenancyPromise, getMyInboxUnreadCounts()]);
  const isTenant = Boolean(tenancy);
  return (
    <>
      <header>
        <h1 className="text-2xl font-bold text-stone-900">Hej {firstName}!</h1>
        {roles.length > 0 && <div aria-label="Mina roller" className="mt-2 flex flex-wrap gap-2">
          {getPersonRoleLabels(roles).map(role => <span key={role} className="badge bg-brand-50 text-brand-800">{role}</span>)}
        </div>}
        <p className="mt-1 text-stone-500">
          {isTenant
            ? "Här är en översikt över ditt boende, dina fakturor och dina ärenden."
            : roles.includes("TENANT") ? "Du är registrerad som hyresgäst. Du kan även söka andra bostäder. Boendeuppgifter visas när ett aktivt avtal finns."
            : "Här följer du dina ansökningar, fakturor och ärenden – även efter utflyttning."}
        </p>
      </header>
      {isTenant && (
        <section aria-label="Vanliga ärenden" className="grid gap-3 sm:grid-cols-3">
          <Link href="/mina-sidor/felanmalan/ny" className="btn-primary">Gör felanmälan</Link>
          <Link href="/mina-sidor/fakturor" className="btn-secondary">Visa hyresavier</Link>
          <Link href="/mina-sidor/meddelanden" className="btn-secondary">Meddelanden{unreadMessages > 0 ? ` (${unreadMessages} olästa)` : ""}</Link>
        </section>
      )}

      {!isTenant && (
        <section aria-labelledby="kom-igang" className="card border-l-4 border-l-brand-600 p-5">
          <h2 id="kom-igang" className="font-semibold text-stone-900">Kom igång som bostadssökande</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Link href="/mina-sidor/profil" className="rounded-lg bg-brand-50 p-3 text-sm font-medium text-brand-800 hover:bg-brand-100">
              1. Kontrollera din profil
            </Link>
            <Link href="/lediga-bostader" className="rounded-lg bg-brand-50 p-3 text-sm font-medium text-brand-800 hover:bg-brand-100">
              2. Hitta en bostad
            </Link>
            <Link href="/mina-sidor/ansokningar" className="rounded-lg bg-brand-50 p-3 text-sm font-medium text-brand-800 hover:bg-brand-100">
              3. Följ dina ansökningar
            </Link>
          </div>
        </section>
      )}
    </>
  );
}

async function OverviewDetails({ personId, organizationId, tenancyPromise }: {
  personId: string; organizationId: string | null; tenancyPromise: TenancyPromise;
}) {
  const brand = getBranding();

  const [tenancy, { activeContracts, unsignedForPerson }, applications, counts, upcomingViewings, importantMessages, importantNotifications] =
    await Promise.all([
      tenancyPromise,
      getOverviewContracts(personId),
      listMyApplications({ statuses: ["OFFER_SENT"], limit: 5 }),
      getMyPortalSummary(personId, organizationId),
      listMyUpcomingViewings(3),
      listMyInboxPage("message", 1, true, { importantOnly: true }, 3),
      listMyInboxPage("notification", 1, true, { importantOnly: true }, 3),
    ]);
  const isTenant = Boolean(tenancy);
  const pendingOffers: Record<string, any>[] = applications.flatMap((application) =>
    (application.offers as Record<string, any>[])
      .filter((offer) => offer.personId === personId && isOpenOffer(offer as {status:string;expiresAt:string}))
      .map((offer) => ({ ...offer, applicationId: application.id, listing: application.listing } as Record<string, any>))
  );
  const {
    unpaidInvoices,
    activeRequests,
    unpaidInvoiceCount,
    activeRequestCount,
    activeApplicationCount,
    unreadMessages,
    unreadNotifications,
    notifications,
    favoritesCount,
    savedSearchesCount,
  } = counts;

  return (
    <>
      {(importantMessages.items.length > 0 || importantNotifications.items.length > 0) && <section className="card space-y-3 border-l-4 border-l-amber-500 p-5" aria-labelledby="important-notices"><h2 id="important-notices" className="font-semibold">Viktig information från oss</h2><ul className="space-y-2">{[
        ...importantMessages.items.map(item => ({ ...item, kind: "meddelanden" })), ...importantNotifications.items.map(item => ({ ...item, kind: "notiser" })),
      ].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(item => <li key={`${item.kind}-${item.id}`}><Link prefetch={false} href={`/mina-sidor/meddelanden/${encodeURIComponent(item.id)}?typ=${item.kind}&viktigt=1&olasta=1`} className="block min-h-11 rounded p-2 hover:bg-amber-50"><span className="font-medium text-brand-800 underline">{item.title}</span><p className="mt-1 line-clamp-2 text-sm text-stone-600">{item.body}</p></Link></li>)}</ul>
        <div className="flex flex-wrap gap-2">
          {importantMessages.total > 0 && <Link className="btn-secondary" href="/mina-sidor/meddelanden?typ=meddelanden&viktigt=1&olasta=1">Visa viktiga meddelanden</Link>}
          {importantNotifications.total > 0 && <Link className="btn-secondary" href="/mina-sidor/meddelanden?typ=notiser&viktigt=1&olasta=1">Visa viktiga notiser</Link>}
        </div>
      </section>}

      {unpaidInvoices[0] && (
        <Link href={`/mina-sidor/fakturor/${unpaidInvoices[0].id}`} className="card block p-5 hover:shadow-md">
          <p className="text-sm font-semibold text-stone-600">Obetald faktura</p>
          <p className="mt-1 text-2xl font-bold tabular-nums">{formatInvoiceAmount(invoiceBalance(unpaidInvoices[0].totalAmount, unpaidInvoices[0].paidAmount), unpaidInvoices[0].currency)}</p>
          <p className="mt-1 text-sm text-stone-600">Förfallodatum {new Date(unpaidInvoices[0].dueDate).toLocaleDateString("sv-SE")}</p>
          <p className="mt-3 text-sm font-semibold text-brand-700 underline">Visa betalningsuppgifter</p>
        </Link>
      )}

      {/* Kräver åtgärd */}
      {(pendingOffers.length > 0 || unsignedForPerson.length > 0) && (
        <section aria-labelledby="atgard" className="space-y-3">
          <h2 id="atgard" className="text-lg font-semibold text-stone-900">Det här behöver du göra</h2>
          {pendingOffers.map((offer) => (
            <div key={offer.id} className="card flex flex-col gap-3 border-l-4 border-l-accent-500 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-semibold text-stone-900">Erbjudande: {offer.listing.title}</p>
                <p className="text-sm text-stone-500">
                  Svara senast {formatViewingDateTime(offer.expiresAt)}
                </p>
              </div>
              <Link href={`/mina-sidor/ansokningar/${offer.applicationId}`} className="btn-accent shrink-0">Svara på erbjudandet</Link>
            </div>
          ))}
          {unsignedForPerson.map((contract) => (
            <div key={contract.id} className="card flex flex-col gap-3 border-l-4 border-l-brand-600 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-semibold text-stone-900">Avtal att signera: {contract.contractNumber}</p>
                <p className="text-sm text-stone-500">{contract.unit.address}, {contract.unit.city}</p>
              </div>
              <Link href={`/mina-sidor/avtal/${contract.id}`} className="btn-primary shrink-0">Öppna och signera</Link>
            </div>
          ))}
          <Link href="/mina-sidor/ansokningar?status=erbjudande" className="btn-secondary">Visa alla erbjudanden</Link>
        </section>
      )}

      {/* Nyckeltal */}
      <section aria-label="Sammanfattning" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {isTenant || unpaidInvoiceCount > 0 || activeRequestCount > 0 ? (
          <>
            {isTenant && <Link href="/mina-sidor/boende" className="card p-4 transition hover:shadow-md">
              <p className="text-sm text-stone-500">Nuvarande boende</p>
              <p className="mt-1 text-xl font-bold text-stone-900">
                {activeContracts.length > 0 ? activeContracts[0].unit.address : "Inget aktivt avtal"}
              </p>
              {activeContracts.length > 1 && (
                <p className="text-xs text-stone-500">+{activeContracts.length - 1} fler avtal</p>
              )}
            </Link>}
            <Link href="/mina-sidor/fakturor" className="card p-4 transition hover:shadow-md">
              <p className="text-sm text-stone-500">Obetalda fakturor</p>
              <p className={`mt-1 text-xl font-bold ${unpaidInvoiceCount > 0 ? "text-red-700" : "text-stone-900"}`}>
                {unpaidInvoiceCount} st
              </p>
              {unpaidInvoices[0] && (
                <p className="text-xs text-stone-500">
                  Förfallodatum {new Date(unpaidInvoices[0].dueDate).toLocaleDateString("sv-SE")}
                </p>
              )}
            </Link>
            <Link href="/mina-sidor/felanmalan" className="card p-4 transition hover:shadow-md">
              <p className="text-sm text-stone-500">Aktiva felanmälningar</p>
              <p className="mt-1 text-xl font-bold text-stone-900">{activeRequestCount} st</p>
            </Link>
          </>
        ) : (
          <>
            <Link href="/mina-sidor/favoriter" className="card p-4 transition hover:shadow-md">
              <p className="text-sm text-stone-500">Sparade favoriter</p>
              <p className="mt-1 text-xl font-bold text-stone-900">{favoritesCount} st</p>
            </Link>
            <Link href="/mina-sidor/bevakningar" className="card p-4 transition hover:shadow-md">
              <p className="text-sm text-stone-500">Sparade sökningar</p>
              <p className="mt-1 text-xl font-bold text-stone-900">{savedSearchesCount} st</p>
            </Link>
            <Link href="/mina-sidor/meddelanden" className="card p-4 transition hover:shadow-md">
              <p className="text-sm text-stone-500">Olästa meddelanden</p>
              <p className="mt-1 text-xl font-bold text-stone-900">{unreadMessages} st</p>
            </Link>
          </>
        )}
        <Link href="/mina-sidor/ansokningar" className="card p-4 transition hover:shadow-md">
          <p className="text-sm text-stone-500">Pågående ansökningar</p>
          <p className="mt-1 text-xl font-bold text-stone-900">{activeApplicationCount} st</p>
        </Link>
      </section>

      {activeRequests.length > 0 && <section className="card space-y-3 p-5" aria-labelledby="active-maintenance"><h2 id="active-maintenance" className="font-semibold">Pågående felanmälningar</h2>{activeRequestCount > activeRequests.length && <p className="text-sm text-stone-600">Visar {activeRequests.length} av {activeRequestCount} aktiva ärenden.</p>}<ul className="divide-y divide-stone-100">{activeRequests.map(request => <li key={request.id}><Link href={`/mina-sidor/felanmalan/${request.id}`} className="flex min-h-11 flex-wrap items-center justify-between gap-3 rounded py-3"><span className="font-medium text-brand-800">#{request.requestNumber} · {request.title}</span><MaintenanceStatusBadge status={request.status} audience="tenant" /></Link></li>)}</ul><Link href="/mina-sidor/felanmalan" className="btn-secondary">Visa alla felanmälningar</Link></section>}

      <div className={`grid gap-6 ${isTenant ? "lg:grid-cols-2" : ""}`}>
        {/* Nästa faktura */}
        {(isTenant || unpaidInvoiceCount > 0) && <section aria-labelledby="fakturor" className="card p-5">
          <div className="flex items-center justify-between">
            <h2 id="fakturor" className="font-semibold text-stone-900">Fakturor</h2>
            <Link href="/mina-sidor/fakturor" className="inline-flex min-h-11 min-w-11 items-center text-sm font-medium text-brand-700 hover:underline">Visa alla</Link>
          </div>
          {unpaidInvoiceCount > unpaidInvoices.length && <p className="mt-2 text-sm text-stone-600">Visar {unpaidInvoices.length} av {unpaidInvoiceCount} obetalda fakturor.</p>}
          {unpaidInvoices.length === 0 ? (
            <p className="mt-3 text-sm text-stone-500">{unpaidInvoiceCount > 0 ? "Under Mina fakturor hittar du dina obetalda fakturor." : "Du har inga obetalda fakturor."}</p>
          ) : (
            <ul className="mt-3 divide-y divide-stone-100">
              {unpaidInvoices.map((inv) => (
                <li key={inv.id}>
                  <Link href={`/mina-sidor/fakturor/${inv.id}`} className="flex min-h-11 flex-wrap items-center justify-between gap-2 rounded py-2.5 text-sm hover:bg-stone-50">
                  <span>
                    <span className="font-medium text-stone-900">{inv.invoiceNumber}</span>
                    <span className="ml-2 text-stone-500">
                      förfaller {new Date(inv.dueDate).toLocaleDateString("sv-SE")}
                    </span>
                  </span>
                  <span className="font-semibold text-stone-900">
                    {formatInvoiceAmount(invoiceBalance(inv.totalAmount, inv.paidAmount), inv.currency)}
                  </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>}

        {/* Meddelanden och notiser */}
        <section aria-labelledby="handelser" className="card p-5">
          <div className="flex items-center justify-between">
            <h2 id="handelser" className="font-semibold text-stone-900">
              Händelser {unreadNotifications > 0 && <span className="badge ml-1 bg-brand-700 text-white">{unreadNotifications} olästa</span>}
            </h2>
            <Link href="/mina-sidor/meddelanden?typ=notiser&olasta=1" className="inline-flex min-h-11 min-w-11 items-center text-sm font-medium text-brand-700 hover:underline">Olästa notiser</Link>
          </div>
          {notifications.length === 0 ? (
            <p className="mt-3 text-sm text-stone-500">{unreadNotifications ? "Öppna olästa notiser för att se aktuella händelser." : "Inga nya händelser."}</p>
          ) : (
            <ul className="mt-3 divide-y divide-stone-100">
              {notifications.map((n) => (
                <li key={n.id} className="py-2.5 text-sm">
                  <Link prefetch={false} href={`/mina-sidor/meddelanden/${encodeURIComponent(n.id)}?typ=notiser&olasta=1`} className="inline-flex min-h-11 items-center font-medium text-brand-800 underline">{n.title}</Link>
                  <p className="text-stone-500">{n.body}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Kommande visningar */}
      {upcomingViewings.length > 0 && (
        <section aria-labelledby="visningar" className="card p-5">
          <h2 id="visningar" className="font-semibold text-stone-900">Kommande visningar</h2>
          <ul className="mt-3 divide-y divide-stone-100">
            {upcomingViewings.map((va) => (
              <li key={va.id} className="py-2.5 text-sm">
                <p className="font-medium text-stone-900">{va.listingTitle}</p>
                <p className="text-stone-500">
                  {formatViewingDateTime(va.startsAt)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {isTenant && <section className="card space-y-3 p-5" aria-labelledby="landlord-contact"><h2 id="landlord-contact" className="font-semibold">Kontakta din fastighetsvärd</h2><div className="flex flex-wrap gap-3">{brand.phone && <a href={`tel:${brand.phone.href}`} className="btn-secondary">Ring {brand.phone.display}</a>}<a href={`mailto:${brand.supportEmail}`} className="btn-secondary">{brand.supportEmail}</a><Link href="/kontakt" className="btn-secondary">Alla kontaktuppgifter</Link></div><p className="rounded-lg bg-amber-50 p-3 text-sm"><EmergencyContact /></p></section>}

      {/* Genvägar */}
      <section aria-label="Genvägar" className="grid gap-4 sm:grid-cols-3">
        <Link href="/lediga-bostader" className={isTenant ? "btn-secondary" : "btn-primary"}>Sök lediga bostäder</Link>
        <Link href="/mina-sidor/favoriter" className="btn-secondary justify-center">Favoriter ({favoritesCount})</Link>
        <Link href="/mina-sidor/bevakningar" className="btn-secondary justify-center">Sparade sökningar ({savedSearchesCount})</Link>
      </section>
    </>
  );
}
