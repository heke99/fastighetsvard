import { Suspense } from "react";
import { redirect } from "next/navigation";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { getCurrentUserSession, loginHrefForRequest } from "@/lib/auth";
import { defaultDashboardForRoles } from "@/lib/role-routing";
import { getCurrentActiveTenancy } from "@/lib/repositories/public-catalog";
import { listMyContracts } from "@/lib/repositories/portal-records";
import { stockholmDay } from "@/lib/stockholm-time";
import { PortalNav } from "./PortalNav";
import { getMyInboxUnreadCount } from "@/lib/repositories/portal-inbox";
import { SessionUnavailable } from "@/components/ui/PageFeedback";

async function RentalNavigation({ isTenant, hasPerson, unread }: {
  isTenant: boolean;
  hasPerson: boolean;
  unread: number;
}) {
  const rentals = hasPerson && !isTenant ? await listMyContracts({
    statuses: ["SIGNED", "ACTIVE", "TERMINATED", "ENDED"], roles: ["TENANT", "CO_TENANT"],
  }) : [];
  const today = stockholmDay(new Date().toISOString());
  const upcoming = rentals.some(row => ["SIGNED", "ACTIVE"].includes(row.status) &&
    typeof row.startDate === "string" && stockholmDay(row.startDate) > today);
  const former = rentals.some(row => ["TERMINATED", "ENDED", "ACTIVE"].includes(row.status) &&
    typeof row.startDate === "string" && stockholmDay(row.startDate) <= today);

  return <PortalNav isTenant={isTenant} upcoming={upcoming} former={former} unreadCount={unread} />;
}

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const { status, user } = await getCurrentUserSession();
  if (status === "unavailable") return <main className="p-5"><SessionUnavailable /></main>;
  if (!user) redirect(await loginHrefForRequest("/mina-sidor"));
  const dashboardHref = defaultDashboardForRoles(user.roleSlugs);
  if (dashboardHref !== "/mina-sidor") redirect(dashboardHref);

  const [unreadCount, isTenant] = await Promise.all([
    user.personId ? getMyInboxUnreadCount() : 0,
    user.personId ? getCurrentActiveTenancy().then(Boolean) : false,
  ]);

  return (
    <div className="flex min-h-screen flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0">
      <SiteHeader
        user={{
          name: user.person ? user.person.firstName : user.email,
          isTenant,
          dashboardHref,
        }}
      />
      <main id="huvudinnehall" className="flex-1 bg-stone-50">
        <div className="mx-auto grid max-w-7xl gap-4 px-4 py-8 sm:px-6 lg:grid-cols-[240px_1fr] lg:gap-8">
          <aside aria-label="Mina sidor-meny">
            <Suspense fallback={<div className="min-h-11 rounded-lg bg-stone-100 lg:min-h-96" role="status">
              <span className="sr-only">Hämtar menyn …</span>
            </div>}>
              <RentalNavigation isTenant={isTenant} hasPerson={Boolean(user.personId)} unread={unreadCount} />
            </Suspense>
          </aside>
          <div className="min-w-0">{children}</div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

export const dynamic = "force-dynamic";
