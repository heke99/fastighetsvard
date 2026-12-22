import { RentalOccupancy } from "@/components/admin/RentalOccupancy";
import { getRentalOccupancy } from "@/lib/repositories/rental-occupancy";
import { QueryForm } from "@/components/QueryForm";
import { adminWorkspace } from "@/lib/admin-workspace";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { formatInvoiceAmount } from "@/lib/invoice-money";
import { getAdminDashboardMetrics, getAdminInvoiceCurrencyMetrics, getAdminDashboardPropertyOverview } from "@/lib/repositories/admin-records";
import {
  getRoleDisplayNames,
  hasOperationalPermission,
  hasPermission,
  type Action,
  type Resource,
} from "@/lib/permissions";

export const metadata = { title: "Admin – Översikt" };

export default async function AdminDashboardPage({ searchParams }: { searchParams: Promise<{ fastighet?: string | string[] }> }) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId) redirect("/logga-in");
  if (user.permissions.length === 0) {
    if (hasOperationalPermission(user, "listings", "read")) redirect("/admin/annonser");
    if (hasOperationalPermission(user, "applications", "read")) redirect("/admin/ansokningar");
  }
  const organizationId = user.organizationId;

  const { fastighet } = await searchParams;
  const propertyId = typeof fastighet === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(fastighet) ? fastighet : undefined;
  const [metrics, currencyTotals, propertyOverview, occupancy] = await Promise.all([
    getAdminDashboardMetrics(organizationId),
    hasPermission(user.permissions, "invoices", "read") ? getAdminInvoiceCurrencyMetrics(organizationId) : Promise.resolve([]),
    getAdminDashboardPropertyOverview(organizationId, propertyId),
    getRentalOccupancy(propertyId).then(
      summary => ({ summary, unavailable: false }),
      () => ({ summary: null, unavailable: true }),
    ),
  ]);
  const {
    totalUnits, rentedUnits, availableUnits, upcomingUnits,
    publishedListings, activeApplications, contractsAwaitingSignature,
    overdueInvoices, activeMaintenanceRequests, urgentWorkOrders,
    upcomingMoveIns, upcomingMoveOuts, failedWebhooks, pendingReviewItems,
    failedSyncJobs,
  } = metrics;

  const rentedStatusRate = totalUnits > 0 ? Math.round((rentedUnits / totalUnits) * 100) : 0;
  const otherStatusRate = totalUnits>0 ? 100 - rentedStatusRate : 0;

  const cards: { label: string; value: string | number; href: string; alert?: boolean; permission: { resource: Resource; action: Action } }[] = [
    { label: "Totalt antal objekt", value: totalUnits, href: "/admin/objekt", permission: { resource: "units", action: "read" } },
    { label: "Objekt med status Uthyrd", value: rentedUnits, href: "/admin/objekt?status=RENTED", permission: { resource: "units", action: "read" } },
    { label: "Objekt öppna för ansökan", value: availableUnits, href: "/admin/objekt?status=available", permission: { resource: "units", action: "read" } },
    { label: "Kommande lediga", value: upcomingUnits, href: "/admin/objekt?status=UPCOMING", permission: { resource: "units", action: "read" } },
    { label: "Publicerade annonser", value: publishedListings, href: "/admin/annonser?status=PUBLISHED", permission: { resource: "listings", action: "read" } },
    { label: "Pågående ansökningar", value: activeApplications, href: "/admin/ansokningar?status=active", permission: { resource: "applications", action: "read" } },
    { label: "Avtal som väntar på signering", value: contractsAwaitingSignature, href: "/admin/avtal?status=awaiting_signature", permission: { resource: "contracts", action: "read" } },
    { label: "Förfallna fakturor", value: overdueInvoices, href: "/admin/fakturor?status=overdue_group", alert: overdueInvoices > 0, permission: { resource: "invoices", action: "read" } },
    { label: "Aktiva felanmälningar", value: activeMaintenanceRequests, href: "/admin/felanmalan", permission: { resource: "maintenance", action: "read" } },
    { label: "Akuta arbetsorder", value: urgentWorkOrders, href: "/admin/arbetsorder?prio=URGENT&status=active", alert: urgentWorkOrders > 0, permission: { resource: "workorders", action: "read" } },
    { label: "Avtalsstart för öppna inflyttningar (30 dgr)", value: upcomingMoveIns, href: "/admin/avtal?status=move_in_30_days", permission: { resource: "contracts", action: "read" } },
    { label: "Inflyttningar med passerad avtalsstart", value: metrics.startedMoveIns, href: "/admin/avtal?status=move_in_overdue", permission: { resource: "contracts", action: "read" } },
    { label: "Inflyttningar med passerad bokad tid", value: metrics.missedMoveIns, href: "/admin/avtal?status=move_in_time_passed", permission: { resource: "contracts", action: "read" } },
    { label: "Obokade inflyttningar", value: metrics.unbookedMoveIns, href: "/admin/avtal?status=move_in_unbooked", permission: { resource: "contracts", action: "read" } },
    { label: "Utflyttningar (30 dgr)", value: upcomingMoveOuts, href: "/admin/uppsagningar?period=30", permission: { resource: "terminations", action: "read" } },
    { label: "Andel objekt med status Uthyrd", value: `${rentedStatusRate} %`, href: "/admin/objekt?status=RENTED", permission: { resource: "units", action: "read" } },
    { label: "Andel objekt med övrig status", value: `${otherStatusRate} %`, href: "/admin/objekt?status=not_rented", permission: { resource: "units", action: "read" } },
    { label: "Inbetalt (externt ekonomisystem)", value: currencyTotals.map(total=>formatInvoiceAmount(total.paidAmount,total.currency)).join(" · ") || "–", href: "/admin/fakturor", permission: { resource: "invoices", action: "read" } },
    { label: "Misslyckade webhooks", value: failedWebhooks, href: "/admin/webhooks?leveransstatus=failed#leveranser", alert: failedWebhooks > 0, permission: { resource: "webhooks", action: "read" } },
    { label: "Misslyckade synkroniseringar", value: failedSyncJobs, href: "/admin/integrationer?jobbstatus=failed#synklogg", alert: failedSyncJobs > 0, permission: { resource: "integrations", action: "read" } },
    { label: "Poster att granska", value: pendingReviewItems, href: "/admin/integrationer#granskning", alert: pendingReviewItems > 0, permission: { resource: "integrations", action: "read" } },
  ];
  const visibleCards = cards.filter((card) =>
    hasPermission(user.permissions, card.permission.resource, card.permission.action)
  );
  const roleNames = getRoleDisplayNames(user.roleSlugs, user.roleNames);
  const priorityCards = visibleCards.filter(card => card.alert);
  const remainingCards = visibleCards.filter(card => !card.alert);
  const workspace = adminWorkspace(user.roleSlugs);
  const isOwner = user.roleSlugs.includes("property-owner") && !user.roleSlugs.includes("superadmin") && !user.roleSlugs.includes("org-admin");
  const isOperational = user.roleSlugs.some(role => ["caretaker", "facility-worker", "property-manager", "customer-service"].includes(role));
  const groups: { title: string; resources: Resource[] }[] = [
    { title: "Fastigheter och uthyrning", resources: ["units", "listings", "applications", "contracts", "terminations", "reports"] },
    { title: "Förvaltning", resources: ["maintenance", "workorders"] },
    { title: "Ekonomi", resources: ["invoices"] },
    { title: "System", resources: ["webhooks", "integrations"] },
  ];
  if (workspace === "operations") [groups[0], groups[1]] = [groups[1], groups[0]];
  if (workspace === "finance") groups.unshift(...groups.splice(2, 1));
  const dashboardGroups = groups.map(group => ({ ...group, cards: remainingCards.filter(card => group.resources.includes(card.permission.resource)) })).filter(group => group.cards.length > 0);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">Översikt</h1>
          <p className="mt-1 text-stone-500">
            Inloggad som {roleNames.join(", ") || "personal"}. {isOwner ? "Följ annonser, uthyrning och förvaltning." : isOperational ? "Följ aktuella arbetsuppgifter och ärenden." : "Läget just nu i FaddeBos bestånd."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {hasPermission(user.permissions, "contracts", "create") && (
            <Link href="/admin/hyresgaster/ny" className="btn-primary">Lägg till befintlig hyresgäst</Link>
          )}
          {hasOperationalPermission(user, "listings", "read") && hasOperationalPermission(user, "listings", "create") && (
            <Link href="/admin/annonser?vy=ny#ny-annons" className="btn-primary">Ny annons</Link>
          )}
          {hasPermission(user.permissions, "maintenance", "read") && <Link href="/admin/felanmalan" className="btn-secondary">Felanmälningar</Link>}
          {hasOperationalPermission(user, "applications", "read") && <Link href="/admin/ansokningar" className="btn-secondary">Ansökningar</Link>}
          {hasOperationalPermission(user, "listings", "read") && (
            <Link href="/admin/annonser" className="btn-secondary">Annonser</Link>
          )}
        </div>
      </header>

      {occupancy.summary && <RentalOccupancy summary={occupancy.summary} />}
      {occupancy.unavailable && (
        <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          Avtalsbeläggningen är tillfälligt otillgänglig. Ladda om sidan för att hämta den igen.
        </p>
      )}

      {priorityCards.length > 0 && (
        <section aria-labelledby="admin-atgard" className="space-y-3">
          <h2 id="admin-atgard" className="text-lg font-semibold">Behöver uppmärksamhet</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {priorityCards.map(card => (
              <Link key={card.label} href={card.href} className="card border-l-4 border-l-red-500 p-4 hover:shadow-md">
                <p className="text-sm font-medium">{card.label}</p>
                <p className="mt-1 text-2xl font-bold text-red-700">{card.value}</p>
              </Link>
            ))}
          </div>
        </section>
      )}
      {propertyOverview && propertyOverview.properties.length > 0 && <section className="card space-y-4 p-5" aria-labelledby="property-overview"><h2 id="property-overview" className="font-semibold">Fastighetsöversikt</h2><QueryForm className="flex flex-wrap items-end gap-3"><div className="min-w-0 flex-1"><label htmlFor="fastighet" className="label">Välj fastighet</label><select id="fastighet" name="fastighet" className="input" defaultValue={propertyOverview.selected?.id ?? ""}><option value="">Välj fastighet …</option>{propertyOverview.properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div><button type="submit" className="btn-primary">Visa</button></QueryForm>{propertyOverview.selected && propertyOverview.metrics && <><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold break-words">{propertyOverview.selected.name}</h3><Link className="btn-secondary" href={`/admin/fastigheter?fastighet=${encodeURIComponent(propertyOverview.selected.id)}`}>Öppna fastighet</Link></div><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[{label:"Objekt",value:propertyOverview.metrics.units,href:"/admin/objekt"},{label:"Status Uthyrd",value:propertyOverview.metrics.rented,href:"/admin/objekt?status=RENTED"},{label:"Publicerade annonser",value:propertyOverview.metrics.published,href:"/admin/annonser?status=PUBLISHED"},{label:"Öppna felanmälningar",value:propertyOverview.metrics.maintenance,href:"/admin/felanmalan?status=open"}].filter(card => card.value !== null).map(card => <Link key={card.label} className="rounded-lg border p-3" href={`${card.href}${card.href.includes("?") ? "&" : "?"}fastighet=${encodeURIComponent(propertyOverview.selected!.id)}`}><p className="text-sm text-stone-600">{card.label}</p><p className="text-2xl font-bold">{card.value}</p></Link>)}</div></>}</section>}
      {dashboardGroups.length > 0 && <h2 className="text-lg font-semibold">Hela organisationen</h2>}
      {dashboardGroups.map(group => <section key={group.title} aria-label={group.title} className="space-y-3">
      <h2 className="text-lg font-semibold">{group.title}</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {group.cards.map((card) => (
          <Link
            key={card.label}
            href={card.href}
            className={`card p-4 transition hover:shadow-md ${card.alert ? "border-l-4 border-l-red-500" : ""}`}
          >
            <p className="text-sm text-stone-500">{card.label}</p>
            <p className={`mt-1 text-2xl font-bold ${card.alert ? "text-red-700" : "text-stone-900"}`}>
              {card.value}
            </p>
          </Link>
        ))}
      </div>
      </section>)}
    </div>
  );
}
