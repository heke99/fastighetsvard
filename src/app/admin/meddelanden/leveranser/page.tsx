import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { canReadDeliveryHistory, deliveryHistory } from "@/lib/repositories/delivery-history";
import { AdminPagination, parseAdminPage, parseAdminPageSize } from "@/components/admin/AdminPagination";
import { formatViewingDateTime as time } from "@/lib/viewing-time";

const labels = new Map(Object.entries({
  PENDING:"I kö", PROCESSING:"Bearbetas", FAILED:"Väntar på nytt försök", DEAD_LETTER:"Stoppad",
  accepted:"Accepterad av leverantören", completed:"Avslutad utan leveransbevis", skipped:"Överhoppad",
  sent:"Skickad", delivery_delayed:"Försenad", delivered:"Levererad till mottagande server",
  failed:"Misslyckad", suppressed:"Spärrad", bounced:"Studsad", complained:"Skräppostanmäld",
  email_delivery_unknown:"Okänd leverans. Kontrollera hos leverantören före nytt försök.",
  email_delivery_permanent:"Permanent fel", email_delivery_temporary:"Tillfälligt fel",
  retry_window_expired:"Tidsgränsen för nya försök har passerat",
  recipient_or_source_no_longer_eligible:"Mottagaren eller underlaget uppfyller inte längre villkoren",
  email_delivery_failed:"Leveransförsöket misslyckades",
}));

export const metadata = { title:"Leveranshistorik för portalmejl" };

export default async function History({searchParams}:{searchParams:Promise<{sida?:string;sidstorlek?:string}>}) {
  const user = await getCurrentUser({onUnavailable:"throw"});
  if (!user || !canReadDeliveryHistory(user)) redirect("/admin");
  const params = await searchParams;
  const size = parseAdminPageSize(params.sidstorlek);
  const page = parseAdminPage(params.sida,size);
  const history = await deliveryHistory(user,page,size);
  if (history?.total && page > Math.ceil(history.total/size)) redirect("/admin/meddelanden/leveranser");
  return <div className="max-w-4xl space-y-5">
    <Link href="/admin/meddelanden" className="btn-secondary">Till meddelanden</Link>
    <h1 className="text-2xl font-bold">Leveranshistorik för portalmejl</h1>
    <p>En leverans till mottagande server visar inte om mejlet har lästs. Läsning i Mina sidor visas separat. Mottagarreferensen gäller inom bolaget.</p>
    {!history ? <p role="alert">Historiken kunde inte hämtas. Kontrollera behörigheten eller försök igen.</p> :
    history.total===0 ? <p>Det finns inga portalmejl att visa.</p> : <>
      <ol className="space-y-4">{history.items.map(item=><li key={item.id} className="card space-y-2 p-4 [overflow-wrap:anywhere]">
        <h2 className="font-semibold">{labels.get(item.status) ?? "Okänd status"}</h2>
        {item.reason && <p>{labels.get(item.reason) ?? "Orsaken är okänd"}</p>}
        <p>Köad {time(item.created)} · {item.attempts} försök</p>
        <p>Mottagare {item.recipient ?? "saknar referens"} · Utskick {item.id}</p>
        {item.provider && <p>Resend-ID {item.provider}</p>}
        {item.completed && <p>Köjobbet avslutades {time(item.completed)}</p>}
        {item.events.length>0 && <ol>{item.events.map(event=><li key={event.kind}>{time(event.time)} · {labels.get(event.kind) ?? "Okänd händelse"}</li>)}</ol>}
        <p>{item.portalRead ? "Markerat som läst i Mina sidor " + time(item.portalRead) : "Ingen registrerad läsning i Mina sidor"}</p>
      </li>)}</ol>
      <AdminPagination page={page} total={history.total} pageSize={size}/>
    </>}
  </div>;
}
