import Link from "next/link";
import photos from "@/lib/home-photos.json";

export const metadata = {
  title: "Bildkällor",
  description: "Fotografer, originalkällor och licenser för fotografierna på FaddeBos startsida.",
};

export default function PhotoCreditsPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
      <h1 className="text-3xl font-bold text-stone-900 sm:text-4xl">Bildkällor</h1>
      <p className="mt-3 max-w-3xl leading-relaxed text-stone-600">På startsidan visar vi fotografier från våra orter och omgivningar. Fotografierna är hämtade från Wikimedia Commons. De illustrerar miljöerna och visar inte nödvändigtvis FaddeBos egna fastigheter.</p>
      <div className="mt-8 grid gap-5 sm:grid-cols-2">
        {photos.map(photo => (
          <figure key={photo.key} className="card min-w-0 overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/hero/${photo.key}-800.webp`} alt={photo.name} loading="lazy" decoding="async" className="aspect-[16/9] w-full object-cover"/>
            <figcaption className="space-y-2 p-5 text-sm leading-relaxed text-stone-700">
              <h2 className="text-lg font-semibold text-stone-900">{photo.name}</h2>
              <p>Foto: {photo.author}</p>
              <p>Licens: <a className="font-medium text-brand-700 underline" href={`https://creativecommons.org/licenses/${photo.licensePath}/`}>{photo.license}</a>.</p>
              <p>Bilderna har anpassats i storlek och konverterats till WebP-format. Mobilbilderna är beskurna i mitten. Bilderna beskärs även vid visning. Den bearbetade bilden omfattas av samma licens som originalet.</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <a className="inline-flex min-h-11 items-center font-medium text-brand-700 underline" href={`https://commons.wikimedia.org/wiki/File:${encodeURIComponent(photo.file)}`}>Original och källinformation</a>
                <a className="inline-flex min-h-11 items-center font-medium text-brand-700 underline" href={`/hero/${photo.key}-1600.webp`}>Bearbetad bild</a>
              </div>
            </figcaption>
          </figure>
        ))}
      </div>
      <p className="mt-6 text-sm text-stone-600">Licensvillkoren för respektive fotografi gäller oberoende av webbplatsens övriga upphovsrättsinformation.</p>
      <Link href="/" className="btn-secondary mt-6">Till startsidan</Link>
    </div>
  );
}
