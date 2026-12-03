import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { listInternalTransfers } from "@/lib/repositories/internal-transfers";
import { contractDateLabel } from "@/lib/contract-presentation";
import { ContractStatusBadge } from "@/components/StatusBadges";
import { ActionForm } from "@/components/admin/ActionForm";
import { AdminPagination, parseAdminPage, parseAdminPageSize } from "@/components/admin/AdminPagination";
import { runInternalTransferAction } from "./actions";

export const metadata = { title: "Admin – Interna omflyttningar" };

export default async function InternalTransfersPage({ searchParams }: {
  searchParams: Promise<{ sida?: string | string[]; sidstorlek?: string | string[] }>;
}) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId || !hasPermission(user.permissions, "contracts", "read")) redirect("/admin");
  const query = await searchParams;
  const pageSize = parseAdminPageSize(query.sidstorlek);
  const page = parseAdminPage(query.sida, pageSize);
  const { items, total } = await listInternalTransfers(page, pageSize);
  const canUpdate = hasPermission(user.permissions, "contracts", "update");
  return (
    <div className="space-y-6">
      <header className="space-y-3">
        <h1 className="text-2xl font-bold text-stone-900">Interna omflyttningar</h1>
        <p className="max-w-3xl text-sm text-stone-600">Här hanterar du accepterade erbjudanden om byte av bostad inom vårt bestånd. Ta ansvar för ärendet, välj det tidigare avtalet och spara slutdatumet. Bekräfta samordningen när det nya avtalet är signerat och aktiverat.</p>
        <nav className="flex flex-wrap gap-3" aria-label="Avtalsärenden">
          <Link className="btn-secondary" href="/admin/avtal">Avtal</Link>
          {hasPermission(user.permissions, "terminations", "read") && <Link className="btn-secondary" href="/admin/uppsagningar">Uppsägningar och avflyttning</Link>}
        </nav>
      </header>
      {items.length === 0 && <p className="card p-5 text-stone-600">Inga omflyttningsärenden på den här sidan.</p>}
      {items.map(item => {
        const owns = item.responsibleUserId === user.id;
        const planned = Boolean(item.oldContractId && item.approvedEndDate);
        const canPlan = canUpdate && owns && item.status === "PENDING"
          && ["SENT_FOR_SIGNING", "PARTIALLY_SIGNED", "SIGNED", "ACTIVE"].includes(item.newContract.status);
        const previousDay = new Date(item.newContract.startDate.slice(0, 10));
        previousDay.setUTCDate(previousDay.getUTCDate() - 1);
        const earliest = item.oldContractOptions.map(option => option.earliestEndDate).sort()[0];
        const suggestedDate = earliest && Number.isFinite(previousDay.getTime())
          ? [earliest, previousDay.toISOString().slice(0, 10)].sort().at(-1) : earliest;
        return (
          <article key={item.id} id={`omflyttning-${item.id}`} aria-labelledby={`transfer-title-${item.id}`} className="card space-y-4 p-5">
            <header className="flex flex-wrap items-start justify-between gap-3">
              <div><h2 id={`transfer-title-${item.id}`} className="text-lg font-semibold">Omflyttning till {item.newContract.contractNumber}</h2><p className="text-sm text-stone-600">{item.newContract.address}</p></div>
              <span className="badge bg-stone-100 text-stone-700">{item.status === "PENDING" ? "Väntar på samordning" : item.status === "CONFIRMED" ? "Samordning bekräftad" : "Stängd utan samordning"}</span>
            </header>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div><dt className="text-stone-600">Nytt avtal</dt><dd><Link className="inline-flex min-h-11 items-center text-brand-700 underline" href={`/admin/avtal?avtal=${encodeURIComponent(item.newContract.id)}`}>{item.newContract.contractNumber}</Link> · <ContractStatusBadge status={item.newContract.status} /><p>Start {contractDateLabel(item.newContract.startDate)}</p></dd></div>
              <div><dt className="text-stone-600">Ansvarig handläggare</dt><dd className="pt-2 font-medium">{owns ? "Du ansvarar för ärendet" : item.responsibleName ?? (item.responsibleUserId ? "Tilldelad handläggare" : "Ingen handläggare tilldelad")}</dd></div>
              <div><dt className="text-stone-600">Gammalt avtal</dt><dd>{item.oldContract ? <><Link className="inline-flex min-h-11 items-center text-brand-700 underline" href={`/admin/avtal?avtal=${encodeURIComponent(item.oldContract.id)}`}>{item.oldContract.contractNumber}</Link><p>{item.oldContract.address}</p></> : "Väljs av handläggaren"}</dd></div>
              <div><dt className="text-stone-600">{item.status === "CONFIRMED" ? "Bekräftat slutdatum" : "Planerat slutdatum"}</dt><dd className="pt-2 font-medium">{item.approvedEndDate ? contractDateLabel(item.approvedEndDate) : "Inte valt"}</dd></div>
            </dl>
            {item.status === "PENDING" && <p className="rounded-lg bg-stone-50 p-3 text-sm">Det gamla avtalet ändras först när samordningen bekräftas. Det fortsätter därefter gälla under uppsägningstiden. Granska tillträde, avflyttning och eventuell överlappande hyra med hyresgästen.</p>}
            {canUpdate && item.status === "PENDING" && !owns && (
              <ActionForm action={runInternalTransferAction} submitLabel={item.responsibleUserId ? "Ta över ansvaret" : "Ta ansvar för ärendet"} submitClassName="btn-secondary">
                <input type="hidden" name="id" value={item.id} /><input type="hidden" name="version" value={item.version} /><input type="hidden" name="intent" value="claim" /><input type="hidden" name="idempotencyKey" value={randomUUID()} />
              </ActionForm>
            )}
            {canPlan && item.oldContractOptions.length > 0 && (
              <details open={!planned}>
                <summary className="min-h-11 cursor-pointer py-3 font-semibold">{planned ? "Ändra samordningsplan" : "Välj gammalt avtal och slutdatum"}</summary>
                <ActionForm action={runInternalTransferAction} submitLabel="Spara samordningsplan" className="space-y-4">
                  <input type="hidden" name="id" value={item.id} /><input type="hidden" name="version" value={item.version} /><input type="hidden" name="intent" value="plan" /><input type="hidden" name="idempotencyKey" value={randomUUID()} />
                  <div><label htmlFor={`transfer-old-${item.id}`} className="label">Gammalt avtal som ska avslutas</label><select id={`transfer-old-${item.id}`} name="oldContractId" required className="input" defaultValue={item.oldContractId ?? ""}><option value="">Välj avtal</option>{item.oldContractOptions.map(option => <option key={option.id} value={option.id}>{option.contractNumber} · {option.address} · tidigast {option.earliestEndDate}</option>)}</select></div>
                  <div><label htmlFor={`transfer-date-${item.id}`} className="label">Godkänt slutdatum för det gamla avtalet</label><input id={`transfer-date-${item.id}`} name="approvedEndDate" type="date" required className="input max-w-xs" min={earliest} defaultValue={item.approvedEndDate?.slice(0, 10) ?? suggestedDate} /><p className="mt-1 text-sm text-stone-600">Slutdatumet ska följa det valda avtalets uppsägningstid och får vara tidigast dagen före det nya avtalets start. Båda avtalen kan gälla samtidigt under en övergång.</p></div>
                  <label className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" name="confirm" value="1" required className="mt-1 h-5 w-5 shrink-0" /><span>Jag har stämt av avtal och datum med hyresgästen. Planen sparas inför separat bekräftelse.</span></label>
                </ActionForm>
              </details>
            )}
            {canPlan && item.oldContractOptions.length === 0 && <p role="status" className="text-sm text-stone-600">Inget aktuellt avtal utan pågående uppsägning kan väljas för den sökande. Granska befintliga avtal och uppsägningar.</p>}
            {item.status === "PENDING" && item.newContract.status !== "ACTIVE" && <p role="status" className="text-sm text-stone-600">Samordningen kan bekräftas först när det nya avtalet är aktivt.</p>}
            {canUpdate && owns && item.status === "PENDING" && planned && item.newContract.status === "ACTIVE" && (
              <ActionForm action={runInternalTransferAction} submitLabel="Bekräfta samordning" className="space-y-3 border-t border-stone-200 pt-4">
                <input type="hidden" name="id" value={item.id} /><input type="hidden" name="version" value={item.version} /><input type="hidden" name="intent" value="confirm" /><input type="hidden" name="idempotencyKey" value={randomUUID()} /><input type="hidden" name="oldContractId" value={item.oldContractId ?? ""} /><input type="hidden" name="approvedEndDate" value={item.approvedEndDate?.slice(0, 10) ?? ""} />
                <p className="text-sm">Bekräftelsen skapar en bekräftad uppsägning för {item.oldContract?.contractNumber} med slutdatum {contractDateLabel(item.approvedEndDate)} och kopplar ihop avtalen.</p>
                <label className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" name="confirm" value="1" required className="mt-1 h-5 w-5 shrink-0" /><span>Jag bekräftar samordningen enligt den sparade planen.</span></label>
              </ActionForm>
            )}
            {item.status === "CONFIRMED" && <p role="status" className="rounded-lg bg-brand-50 p-3 text-sm text-brand-900">Samordningen är bekräftad. Slutför besiktning, nyckelåterlämning och avflyttning i uppsägningsärendet när slutdatumet har nåtts.</p>}
            {canUpdate && owns && item.status === "PENDING" && <details><summary className="min-h-11 cursor-pointer py-3">Stäng utan samordning</summary><ActionForm action={runInternalTransferAction} submitLabel="Stäng omflyttningsärendet" submitClassName="btn-secondary"><input type="hidden" name="id" value={item.id} /><input type="hidden" name="version" value={item.version} /><input type="hidden" name="intent" value="cancel" /><input type="hidden" name="idempotencyKey" value={randomUUID()} /><label className="label">Anledning<textarea name="reason" required maxLength={1000} className="input" /></label><label className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" name="confirm" value="1" required className="mt-1 h-5 w-5 shrink-0" />Jag bekräftar att ärendet stängs utan att avtalen ändras.</label></ActionForm></details>}
          </article>
        );
      })}
      <AdminPagination page={page} pageSize={pageSize} total={total} />
    </div>
  );
}
