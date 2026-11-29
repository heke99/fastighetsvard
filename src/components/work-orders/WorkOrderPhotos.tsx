import { listWorkOrderPhotos } from "@/lib/repositories/work-order-photos";
import { WorkOrderPhotoGallery } from "./WorkOrderPhotoGallery";
import { WorkOrderPhotoUpload } from "./WorkOrderPhotoUpload";

export async function WorkOrderPhotos({ workOrderId, contractor = false }: { workOrderId: string; contractor?: boolean }) {
  const data = await listWorkOrderPhotos(workOrderId);
  if (!data) return null;
  return <section className="card space-y-4 p-5" aria-labelledby="work-order-photos-heading">
    <h2 id="work-order-photos-heading" className="text-lg font-semibold">Före- och efterbilder</h2>
    <p className="text-sm text-stone-600">Dokumentera arbetets skick före åtgärden och resultatet efteråt. Öppna en bild för att granska detaljerna.</p>
    <WorkOrderPhotoGallery workOrderId={workOrderId} photos={data.photos} />
    {contractor && (data.canUpload ? <WorkOrderPhotoUpload workOrderId={workOrderId} /> : <p className="text-sm text-stone-600">Bilder kan läggas till när uppdraget har accepterats och fram till förvaltningens godkännande.</p>)}
  </section>;
}
