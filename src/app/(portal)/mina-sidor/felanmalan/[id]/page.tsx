import { randomUUID } from "node:crypto";
import { parsePage } from "@/lib/pagination";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { MaintenanceStatusBadge } from "@/components/StatusBadges";
import { getMyMaintenanceRequest } from "@/lib/repositories/portal-records";
import { formatViewingDateTime } from "@/lib/viewing-time";
import { maintenanceRequestLocationLabel } from "@/lib/maintenance-location-label";

import { ReplyForm } from "./ReplyForm";
import { AttachmentForm } from "./AttachmentForm";

export const metadata = { title: "Felanmälan" };

export default async function MaintenanceDetailPage({
  params, searchParams,
}: {
  searchParams?: Promise<{ sida?: string | string[] }>;
  params: Promise<{ id: string }>;
}) {
  const user = await getCurrentUser({ onUnavailable: "throw" });
  if (!user?.personId) redirect("/logga-in");
  const { id } = await params;
  const page = parsePage((await searchParams)?.sida);

  const request = await getMyMaintenanceRequest(user.personId, id);
  if (!request) notFound();

  return (
    <div className="space-y-6">
      <nav aria-label="Brödsmulor" className="text-sm text-stone-500">
        <Link href={page > 1 ? `/mina-sidor/felanmalan?sida=${page}` : "/mina-sidor/felanmalan"} className="hover:text-brand-700">← Mina felanmälningar</Link>
      </nav>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-bold text-stone-900">
            #{request.requestNumber} · {request.title}
          </h1>
          <p className="mt-1 text-stone-500">
            {maintenanceRequestLocationLabel(request)} ·{" "}
            {request.category}
            {request.room ? ` · ${request.room}` : ""}
          </p>
        </div>
        <MaintenanceStatusBadge status={request.status} audience="tenant" />
      </header>

      <section aria-labelledby="beskrivning" className="card p-5">
        <h2 id="beskrivning" className="font-semibold text-stone-900">Beskrivning</h2>
        <p className="mt-2 whitespace-pre-line break-words [overflow-wrap:anywhere] text-sm leading-relaxed text-stone-600">
          {request.description}
        </p>
        <dl className="mt-4 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
          {request.room && <div><dt>Rum eller område</dt><dd>{request.room}</dd></div>}
          {request.subcategory && <div><dt>Typ av problem</dt><dd>{request.subcategory}</dd></div>}
          {request.discoveredAt && <div><dt>Upptäcktes</dt><dd>{request.discoveredAt.slice(0, 10)}</dd></div>}
          <div className="flex justify-between border-b border-stone-100 py-1.5">
            <dt className="text-stone-500">Anmäld</dt>
            <dd className="font-medium">{formatViewingDateTime(request.createdAt)}</dd>
          </div>
          <div className="flex justify-between border-b border-stone-100 py-1.5">
            <dt className="text-stone-500">Prioritet</dt>
            <dd className="font-medium">
              {request.priority === "URGENT" ? "Akut" : request.priority === "HIGH" ? "Hög" : request.priority === "LOW" ? "Låg" : "Normal"}
            </dd>
          </div>
          <div className="flex justify-between border-b border-stone-100 py-1.5">
            <dt className="text-stone-500">Huvudnyckel</dt>
            <dd className="font-medium">{!request.unitId ? "Ej tillämpligt" : request.masterKeyAllowed ? "Tillåten" : "Ej tillåten"}</dd>
          </div>
          <div className="flex justify-between border-b border-stone-100 py-1.5">
            <dt className="text-stone-500">Husdjur i bostaden</dt>
            <dd className="font-medium">{!request.unitId ? "Ej tillämpligt" : request.petsInHome ? "Ja" : "Nej"}</dd>
          </div>
        </dl>
      </section>

        <section aria-labelledby="bilagor" className="card p-4 sm:p-5">
          <h2 id="bilagor" className="font-semibold text-stone-900">Bilagor</h2>
          {request.attachments.length === 0 && <p className="mt-2 text-sm text-stone-600">Det finns inga bilagor i det här ärendet.</p>}
          <ul className="mt-3 space-y-2 text-sm">
            {request.attachments.map((attachment) => (
              <li key={attachment.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-stone-50 p-3">
                <span className="min-w-0 break-all font-medium text-stone-800">{attachment.fileName}</span>
                {attachment.id ? (
                  <a href={`/mina-sidor/dokument/${encodeURIComponent(attachment.id)}/fil`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 min-w-11 items-center font-semibold text-brand-700 hover:underline">
                    Öppna bilaga
                  </a>
                ) : (
                  <span className="text-xs text-stone-600">Länken kunde inte skapas</span>
                )}
              </li>
            ))}
          </ul>
          <AttachmentForm key={request.id} requestId={request.id} />
        </section>

      <section aria-labelledby="kommentarer" className="card p-5">
          <h2 id="kommentarer" className="font-semibold text-stone-900">Meddelanden i ärendet</h2>
          <ul className="mt-3 space-y-3">
            {request.comments.map((c) => (
              <li key={c.id} className="rounded-lg bg-stone-50 p-3 text-sm">
                <p className="font-medium text-stone-900">{c.authorName}</p>
                <p className="mt-0.5 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-stone-600">{c.body}</p>
                <p className="mt-1 text-xs text-stone-600">{formatViewingDateTime(c.createdAt)}</p>
              </li>
            ))}
          </ul>
          {["CLOSED", "REJECTED"].includes(request.status) && <p className="mt-3 text-sm">Är problemet kvar? Ett vanligt svar öppnar inte ärendet igen. {process.env.MAINTENANCE_FOLLOW_UP_ENABLED !== "true" && <Link className="underline" href="/mina-sidor/felanmalan/ny">Gör en ny felanmälan</Link>}</p>}
          <ReplyForm key={request.id} canRequestFollowUp={["CLOSED", "REJECTED"].includes(request.status) && process.env.MAINTENANCE_FOLLOW_UP_ENABLED === "true"} requestId={request.id} initialOperationId={randomUUID()} />
      </section>

      <section aria-labelledby="historik" className="card p-5">
        <h2 id="historik" className="font-semibold text-stone-900">Statushistorik</h2>
        <ol className="mt-3 space-y-2 text-sm">
          {request.statusHistory.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="h-2 w-2 shrink-0 rounded-full bg-brand-600" aria-hidden="true" />
              <span className="text-stone-500">{formatViewingDateTime(e.createdAt)}</span>
              <MaintenanceStatusBadge status={e.toStatus} audience="tenant" />
              {e.comment && <span className="min-w-0 basis-full break-words [overflow-wrap:anywhere] pl-5 text-stone-600">{e.comment}</span>}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
