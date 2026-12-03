import { EmergencyContact } from "@/components/EmergencyContact";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { MaintenanceForm } from "./MaintenanceForm";
import { maintenancePropertyLabel } from "@/lib/maintenance-location-label";
import { getMyProfile, listMyRentalUnits } from "@/lib/repositories/portal-records";

export const metadata = { title: "Ny felanmälan" };

export default async function NewMaintenancePage({
  searchParams,
}: {
  searchParams: Promise<{ unit?: string }>;
}) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.personId) redirect("/logga-in?next=/mina-sidor/felanmalan/ny");
  const { unit: preselectedUnit } = await searchParams;

  const [units, profile] = await Promise.all([listMyRentalUnits(), getMyProfile(user.personId)]);
  const properties = [...new Map(units
    .filter((unit) => unit.propertyId)
    .map((unit) => [unit.propertyId, {
      id: unit.propertyId,
      name: maintenancePropertyLabel({name:unit.property?.name,address:unit.property?.address ?? unit.address,city:unit.property?.city ?? unit.city}),
    }] as const)).values()];
  const preselectedUnitId = units.find((unit) => unit.id === preselectedUnit)?.id;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-stone-900">Ny felanmälan</h1>
        <p className="mt-1 text-stone-500">
          Beskriv felet så utförligt som möjligt. Vid akuta fel: <EmergencyContact />
        </p>
      </header>
      {units.length ? <MaintenanceForm persistenceKey={`maintenance-operation:${user.id}`} units={units} properties={properties} preselectedUnitId={preselectedUnitId} initialContactPhone={profile?.phone ?? ""} />
        : <section className="card space-y-4 p-5"><h2 className="font-semibold">Inget aktivt hyresobjekt hittades</h2><p className="text-sm text-stone-600">Du behöver ett aktuellt hyresavtal för att göra en felanmälan här. Kontakta oss om ditt boende saknas. Dina tidigare ärenden finns fortfarande under Mina felanmälningar.</p><div className="flex flex-wrap gap-2"><Link href="/kontakt" className="btn-primary">Kontakta förvaltaren</Link><Link href="/mina-sidor/felanmalan" className="btn-secondary">Mina felanmälningar</Link><Link href="/mina-sidor/avtal" className="btn-secondary">Mina avtal</Link></div></section>}
    </div>
  );
}
