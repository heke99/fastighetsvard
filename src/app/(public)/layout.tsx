import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { getCurrentUser } from "@/lib/auth";
import { defaultDashboardForRoles } from "@/lib/role-routing";

import { getCurrentActiveTenancy } from "@/lib/repositories/public-catalog";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  return (
    <>
      <SiteHeader
        user={
          user
            ? {
                name: user.person ? user.person.firstName : user.email,
                isTenant: Boolean(user.personId && await getCurrentActiveTenancy()),
                dashboardHref: defaultDashboardForRoles(user.roleSlugs),
              }
            : null
        }
      />
      <main id="huvudinnehall" className="flex-1">
        {children}
      </main>
      <SiteFooter />
    </>
  );
}
