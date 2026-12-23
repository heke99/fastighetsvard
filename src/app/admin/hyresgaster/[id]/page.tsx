import { customerMailHref } from "@/lib/mail-signature";
import { CustomerMail, canMailCustomer } from "./CustomerMail";
import { ContactProperty } from "./ContactProperty";
import { trialAccess } from "@/lib/services/mail-trial";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminContractStatus } from "@/components/admin/AdminContractStatus";
import { contractEffectiveEnd } from "@/lib/contract-presentation";
import { ApplicationStatusBadge, InvoiceStatusBadge, MaintenanceStatusBadge } from "@/components/StatusBadges";
import { ActionForm } from "@/components/admin/ActionForm";
import { NotesPanel } from "@/components/admin/NotesPanel";
import { AdminPagination, parseAdminPage, parseAdminPageSize } from "@/components/admin/AdminPagination";
import { getCurrentUser } from "@/lib/auth";
import { getPersonRoleLabels, hasPermission } from "@/lib/permissions";
import { formatInvoiceAmount, invoiceBalance, unpaidInvoiceTotals } from "@/lib/invoice-money";
import { invitationPresentation, portalAccountStatus } from "@/lib/invitation-status";
import { getAdminPersonDetail } from "@/lib/repositories/admin-records";
import { listNotesPage } from "@/lib/repositories/notes";
import { confirmTenantEmailAction } from "../email-actions";
import { sendInvitationFormAction } from "../../actions";

export const metadata = { title: "Admin – Personkort" };
const date = (value: string) => new Date(value).toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" });

export default async function AdminPersonDetailPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ fastighet?: string; listsida?: string; liststorlek?: string; q?: string; skyddade?: string; sida?: string | string[]; meddelanden?: string | string[]; anteckningssida?: string | string[]; sidstorlek?: string | string[] }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const pageSize = parseAdminPageSize(query.sidstorlek);
  const page = parseAdminPage(query.sida, pageSize);
  const messagePage = parseAdminPage(query.meddelanden, pageSize);
  const notePage = parseAdminPage(query.anteckningssida, pageSize);
  const detail = await getAdminPersonDetail(id, page, pageSize, messagePage);
  if (!detail) notFound();
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.organizationId) notFound();
  const listSize = parseAdminPageSize(query.liststorlek);
  const listPage = parseAdminPage(query.listsida, listSize);
  const listFilters = {
    ...(typeof query.fastighet === "string" && query.fastighet ? { fastighet: query.fastighet } : {}),
    ...(typeof query.q === "string" && query.q ? { q: query.q } : {}),
    ...(query.skyddade === "1" && user.roleSlugs?.includes("superadmin") ? { skyddade: "1" } : {}),
  };
  const listContext = query.listsida ? { ...listFilters, listsida: String(listPage), liststorlek: String(listSize) } : {};
  const listHref = query.listsida ? `/admin/hyresgaster?${new URLSearchParams({ ...listFilters, sida: String(listPage), sidstorlek: String(listSize) })}#person-${encodeURIComponent(id)}` : "/admin/hyresgaster";
  const { person, history, contracts, invoices, maintenance, account, invitation, communication } = detail;
  const notes = await listNotesPage({ organizationId: user.organizationId, entityType: "PERSON", entityId: id, page: notePage, pageSize });
  const canUpdate = hasPermission(user.permissions, "persons", "update");
  const accountStatus = portalAccountStatus(account,person.email);
  const invitationState = invitationPresentation(invitation);
  const roleLabels = getPersonRoleLabels(detail.roles.map(role => role.role));
  const unpaid = unpaidInvoiceTotals(detail.openInvoices.filter(invoice => invoiceBalance(invoice.totalAmount, invoice.paidAmount) > 0));
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone:"Europe/Stockholm" }).format(new Date());
  const personQuery = new URLSearchParams({ person: id }).toString();
  return (
    <div className="space-y-6">
      <header className="space-y-3">
        <Link href={listHref} className="btn-secondary">Till hyresgäster och personer</Link>
        <h1 className="text-2xl font-bold text-stone-900 break-words">{person.firstName} {person.lastName}</h1>
        <div className="flex flex-wrap gap-2">{roleLabels.map(label => <span key={label} className="badge bg-brand-50 text-brand-800">{label}</span>)}{roleLabels.length === 0 && <span className="text-sm text-stone-600">Ingen personroll registrerad</span>}</div>
        {!person.protectedIdentity && !user.supplierId && hasPermission(user.permissions,"persons","read") &&
          hasPermission(user.permissions,"properties","read") &&
          <ContactProperty organizationId={user.organizationId} id={id} canUpdate={canUpdate} />}
        {person.protectedIdentity && <p role="note" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900"><strong>Skyddade personuppgifter.</strong> Det här personkortet är endast tillgängligt för superadmin och åtkomsten loggas. Kontaktuppgifter och intern historik ska hanteras enligt organisationens skyddsrutiner.</p>}
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="font-semibold">E-post</dt><dd className="break-words">{person.email || "Saknas"}</dd></div>
          <div><dt className="font-semibold">Telefon</dt><dd>{person.phone || "Saknas"}</dd></div>
          <div><dt className="font-semibold">Kontaktadress</dt><dd>{[person.address, [person.postalCode, person.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") || "Saknas"}</dd></div>
          {detail.references.length > 0 && <div><dt className="font-semibold">Kundreferenser</dt><dd className="break-words">{detail.references.map(reference => `${reference.externalSystem}: ${reference.externalId}`).join(" · ")}</dd></div>}
        </dl>
        {!person.protectedIdentity && <div className="flex flex-wrap gap-2">{person.email && trialAccess(user, "direct") && /@example\.invalid$/i.test(person.email)
          ? <Link className="btn-secondary" href={`/admin/meddelanden/prov?${personQuery}`}>Prova ett nytt mejl</Link>
          : person.email && <a className="btn-secondary" href={customerMailHref(person.email)}>Öppna i mejlprogram</a>}{person.phone && <a className="btn-secondary" href={`tel:${person.phone}`}>Ring</a>}</div>}
        {!person.protectedIdentity && person.email && canMailCustomer(user) &&
          <CustomerMail key={person.email} actorId={user.id} organizationId={user.organizationId}
            id={id} name={person.firstName+" "+person.lastName} email={person.email} />}
      </header>
      <nav aria-label="På personkortet" className="flex flex-wrap gap-2">{[["konto","Konto"], ["boenden","Boenden och avtal"], ["fakturor","Fakturor"], ["felanmalningar","Felanmälningar"], ["ansokningar","Ansökningar"], ["kommunikation","Kommunikation"], ["anteckningar","Anteckningar"]].filter(([id]) => id === "boenden" ? contracts : id === "fakturor" ? invoices : id === "felanmalningar" ? maintenance : id === "ansokningar" ? history : id === "kommunikation" ? communication : true).map(([id,label]) => <a key={id} href={`#${id}`} className="btn-secondary">{label}</a>)}</nav>
      <section id="konto" className="card scroll-mt-36 space-y-3 p-5">
        <h2 className="text-lg font-semibold">Konto och aktivering</h2>
        <p className="font-medium">{accountStatus.label}</p>
        <p className="text-sm text-stone-600">{accountStatus.channel}</p>
        {account?.lastLoginAt && <p className="text-sm text-stone-600">Senast inloggad {date(account.lastLoginAt)}.</p>}
        {invitationState.label && <p className="text-sm text-stone-600">{invitationState.label}{invitation?.expiresAt ? ` · giltig till ${date(invitation.expiresAt)}` : ""}.</p>}
        {!account && canUpdate && !person.email && !person.protectedIdentity && !invitationState.active && (detail.isResident || detail.roles.some(role => role.role === "TENANT")) && (
          <ActionForm action={confirmTenantEmailAction} submitLabel="Spara bekräftad kontaktadress">
            <input type="hidden" name="personId" value={id} />
            <label className="label">Saknad e-postadress<input className="input" type="email" name="email" required maxLength={254} /></label>
            <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="confirmed" value="yes" required />
              Jag har kontrollerat att adressen tillhör hyresgästen. Inbjudan skickas separat.
            </label>
          </ActionForm>
        )}
        {!account && (canUpdate && person.email ? <ActionForm action={sendInvitationFormAction} initialOperationId={randomUUID()} submitLabel={invitationState.hasHistory ? "Skicka ny inbjudan" : "Bjud in till Mina sidor"}><input type="hidden" name="personId" value={id}/><p className="text-sm text-stone-600">Inbjudan skickas till den registrerade e-postadressen. Den tidigare länken gäller tills e-postleverantören har accepterat utskicket och länkbytet har sparats.</p></ActionForm> : <p className="text-sm text-stone-600">{!person.email ? "En e-postadress behövs för att bjuda in personen." : "Du har läsbehörighet. En behörig kollega kan skicka inbjudan."}</p>)}
      </section>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {contracts && <Link href={`/admin/avtal?${personQuery}`} className="card p-4"><p className="text-sm text-stone-600">Avtal</p><p className="text-2xl font-bold">{contracts.total}</p></Link>}
        {invoices && <Link href={`/admin/fakturor?${personQuery}`} className="card p-4"><p className="text-sm text-stone-600">Fakturor</p><p className="text-2xl font-bold">{invoices.total}</p></Link>}
        {maintenance && <Link href={`/admin/felanmalan?status=all&${personQuery}`} className="card p-4"><p className="text-sm text-stone-600">Felanmälningar</p><p className="text-2xl font-bold">{maintenance.total}</p></Link>}
      </div>
      {contracts && <section id="boenden" className="card scroll-mt-36 space-y-3 p-5"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Avtal och boendehistorik</h2><Link href={`/admin/avtal?${personQuery}`} className="btn-secondary">Alla avtal ({contracts.total})</Link></div>{contracts.items.length === 0 ? <p className="text-sm text-stone-600">Inga avtal.</p> : <ul className="divide-y">{contracts.items.map(contract => <li key={contract.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><div><Link className="inline-flex min-h-11 items-center font-medium text-brand-700 underline" href={`/admin/avtal?${personQuery}&avtal=${encodeURIComponent(contract.id)}`}>{contract.unit?.address ?? "Objekt saknas"} · {contract.contractNumber}</Link><p className="text-stone-600">{date(contract.startDate)}{contractEffectiveEnd(contract) ? ` – ${contractEffectiveEnd(contract)}` : " · tills vidare"}</p></div><AdminContractStatus contract={{ ...contract, status:contract.status }} today={today} /></li>)}</ul>}{contracts.total > contracts.items.length && <p className="text-sm text-stone-600">De {contracts.items.length} senaste visas. Öppna alla avtal för fullständig historik.</p>}</section>}
      {invoices && <section id="fakturor" className="card scroll-mt-36 space-y-3 p-5"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Betalningshistorik</h2><Link href={`/admin/fakturor?${personQuery}`} className="btn-secondary">Alla fakturor ({invoices.total})</Link></div><div className="rounded-lg bg-stone-50 p-3 text-sm"><strong>Återstår på obetalda fakturor: </strong>{[...unpaid].map(([currency,total]) => formatInvoiceAmount(total,currency)).join(" · ") || "Inga registrerade obetalda belopp"}<p className="mt-1 text-stone-600">Enligt importerad betalningsinformation. Kreditfakturor visas i fakturahistoriken och räknas inte som skuld.</p></div>{invoices.items.length === 0 ? <p className="text-sm text-stone-600">Inga fakturor.</p> : <ul className="divide-y">{invoices.items.map(invoice => <li key={invoice.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><div><Link className="inline-flex min-h-11 items-center font-medium text-brand-700 underline" href={`/admin/fakturor?${personQuery}&faktura=${encodeURIComponent(invoice.id)}`}>{invoice.invoiceNumber} · {formatInvoiceAmount(invoice.totalAmount, invoice.currency)}</Link><p className="text-stone-600">Förfaller {date(invoice.dueDate)} · betalt {formatInvoiceAmount(invoice.paidAmount,invoice.currency)}</p></div><InvoiceStatusBadge status={invoice.status}/></li>)}</ul>}{invoices.total > invoices.items.length && <p className="text-sm text-stone-600">De {invoices.items.length} senaste visas. Alla fakturor och krediter nås via länken ovan.</p>}</section>}
      {maintenance && <section id="felanmalningar" className="card scroll-mt-36 space-y-3 p-5"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Felanmälningar</h2><Link href={`/admin/felanmalan?status=all&${personQuery}`} className="btn-secondary">Alla felanmälningar ({maintenance.total})</Link></div>{maintenance.items.length === 0 ? <p className="text-sm text-stone-600">Inga felanmälningar.</p> : <ul className="divide-y">{maintenance.items.map(request => <li key={request.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"><Link className="inline-flex min-h-11 items-center font-medium text-brand-700 underline" href={`/admin/felanmalan?status=all&${personQuery}&arende=${encodeURIComponent(request.id)}`}>#{request.requestNumber} · {request.title}</Link><MaintenanceStatusBadge status={request.status}/></li>)}</ul>}</section>}
      {history && <section id="ansokningar" className="card scroll-mt-36 space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Ansökningshistorik</h2><Link className="btn-secondary" href={`/admin/ansokningar?${personQuery}`}>Alla ansökningar ({history.total})</Link></div>
        {history.applications.length === 0 ? <p>Inga ansökningar att visa.</p> : <ul className="divide-y divide-stone-100">{history.applications.map(application => <li key={application.id} className="flex flex-wrap items-center gap-3 py-2 text-sm"><Link href={`/admin/ansokningar/${application.id}?${personQuery}`} className="inline-flex min-h-11 items-center text-brand-700 underline">{application.listing?.title ?? "Öppna ansökan"}</Link><ApplicationStatusBadge status={application.status}/>{application.submittedAt && <span>{date(application.submittedAt)}</span>}</li>)}</ul>}
        <AdminPagination page={page} pageSize={pageSize} total={history.total} query={{ ...listContext, meddelanden: String(messagePage), anteckningssida: String(notePage) }}/>
      </section>}
      {communication && <section id="kommunikation" className="card scroll-mt-36 space-y-3 p-5"><h2 className="text-lg font-semibold">Kommunikationshistorik</h2><p className="text-sm text-stone-600">Meddelanden som skickats eller tagits emot i tjänsten. E-post och telefonsamtal utanför tjänsten ingår inte.</p>{communication.items.length === 0 ? <p>Inga meddelanden.</p> : <ul className="divide-y">{communication.items.map(message => <li key={message.id} className="py-3"><details><summary className="flex flex-wrap gap-2 font-medium"><span className="break-words">{message.subject}</span><span className="text-sm font-normal text-stone-600">{message.senderPersonId === id ? "Från personen" : "Till personen"} · {date(message.createdAt)} · {message.readAt ? "Läst" : "Oläst"}</span></summary><p className="whitespace-pre-wrap break-words text-sm">{message.body}</p></details></li>)}</ul>}<AdminPagination page={messagePage} pageSize={pageSize} total={communication.total} parameter="meddelanden" query={{ ...listContext, sida: String(page) }}/></section>}
      <section id="anteckningar" className="card scroll-mt-36 space-y-4 p-5"><NotesPanel entityType="PERSON" entityId={id} notes={notes.items} canWrite={canUpdate} heading="Interna anteckningar om personen"/><AdminPagination page={notePage} pageSize={pageSize} total={notes.total} parameter="anteckningssida" query={{ ...listContext, sida: String(page), meddelanden: String(messagePage) }}/></section>
      <p className="text-sm text-stone-600">Avtal, ekonomi, ärenden och kommunikation visas enligt din behörighet. Interna anteckningar visas aldrig för personen.</p>
    </div>
  );
}
