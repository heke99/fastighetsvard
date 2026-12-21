import { LISTING_MEDIA_MAX_BYTES, LISTING_MEDIA_MAX_FILES, LISTING_MEDIA_MAX_PIXELS, LISTING_MEDIA_MIME_TYPES, type ListingMediaKind } from "./listing-upload";
import { PROPERTY_PHOTO_MAX_BYTES } from "./property-photo";

const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);
const isHeic = (file: File) => /^image\/hei[cf](?:-sequence)?$/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
export const needsListingConversion = (file: File) => isPdf(file) || isHeic(file);
export function listingFileAccept(kind: ListingMediaKind) {
  return [...LISTING_MEDIA_MIME_TYPES, "image/heic", "image/heif", ".heic", ".heif", ...(kind === "FLOORPLAN" ? ["application/pdf", ".pdf"] : [])].join(",");
}
const basename = (file: File) => file.name.replace(/\.[^.]*$/, "").slice(0,200);
class ListingFileValidationError extends Error {}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality?: number, maxBytes = LISTING_MEDIA_MAX_BYTES): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (!blob || blob.size === 0 || blob.size > maxBytes) {
        reject(new ListingFileValidationError("Den konverterade bilden kunde inte sparas inom filgränsen."));
        return;
      }
      resolve(blob);
    }, type, quality);
  });
}
async function resizePhotoAsJpeg(file: File, maxBytes: number): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > LISTING_MEDIA_MAX_PIXELS) {
      throw new ListingFileValidationError(`Välj en bild på högst ${LISTING_MEDIA_MAX_PIXELS / 1_000_000} megapixlar.`);
    }
    const scale = Math.min(1, 2400 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    try {
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Bildkonvertering saknas.");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await canvasBlob(canvas, "image/jpeg", 0.9, maxBytes);
      return new File([blob], basename(file) + ".jpg", { type: "image/jpeg", lastModified: file.lastModified });
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function convertHeic(file: File, maxBytes = LISTING_MEDIA_MAX_BYTES): Promise<File> {
  try {
    return await resizePhotoAsJpeg(file, maxBytes);
  } catch {
    throw new Error("Den här webbläsaren kan inte konvertera HEIC/HEIF. Öppna bilden på din enhet och exportera som JPG, eller använd ett format som webbläsaren stöder.");
  }
}

export async function preparePropertyPhoto(file: File): Promise<File> {
  if (!file.size) throw new Error("Fastighetsfotot är tomt. Välj en annan bild.");
  if (file.size > LISTING_MEDIA_MAX_BYTES) throw new Error("Välj ett fastighetsfoto på högst 15 MB.");
  if (isHeic(file)) return convertHeic(file, PROPERTY_PHOTO_MAX_BYTES);
  if (file.size <= PROPERTY_PHOTO_MAX_BYTES) return file;
  if (!(LISTING_MEDIA_MIME_TYPES as readonly string[]).includes(file.type)) {
    throw new Error("Välj ett fastighetsfoto i JPG, PNG, WebP eller AVIF.");
  }
  try {
    return await resizePhotoAsJpeg(file, PROPERTY_PHOTO_MAX_BYTES);
  } catch (error) {
    if (error instanceof ListingFileValidationError) throw error;
    throw new Error("Fastighetsfotot kunde inte förminskas. Prova att exportera bilden som JPG och välj den igen.");
  }
}

async function convertPdf(file: File, remaining: number): Promise<File[]> {
  // PDF bytes never leave the browser. Only static PNG pages enter the existing
  // image staging pipeline. The worker is same-origin and no CSP exception is added.
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf-worker/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),useWasm:false,useSystemFonts:true,stopAtErrors:true,maxImageSize:LISTING_MEDIA_MAX_PIXELS});
  try {
    const pdf=await task.promise;
    if (pdf.numPages < 1) throw new ListingFileValidationError("PDF-filen saknar sidor.");
    if (pdf.numPages > remaining) throw new ListingFileValidationError(`PDF-filen har fler sidor än det finns lediga filplatser (högst ${LISTING_MEDIA_MAX_FILES} totalt).`);
    const result: File[]=[];
    for(let i=1;i<=pdf.numPages;i++){
      const page=await pdf.getPage(i);const initial=page.getViewport({scale:1});
      if (!Number.isFinite(initial.width) || !Number.isFinite(initial.height) || initial.width <= 0 || initial.height <= 0) {
        throw new ListingFileValidationError("PDF-sidan har ogiltig storlek.");
      }
      const viewport=page.getViewport({scale:Math.min(3,2400/Math.max(initial.width,initial.height))});
      const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.ceil(viewport.width));canvas.height=Math.max(1,Math.ceil(viewport.height));
      try {
        const canvasContext = canvas.getContext("2d");
        if (!canvasContext) throw new ListingFileValidationError("PDF-konvertering saknas i webbläsaren.");
        await page.render({ canvas, canvasContext, viewport }).promise;
        const blob = await canvasBlob(canvas, "image/png");
        result.push(new File([blob], `${basename(file)}-sida-${i}.png`, { type: "image/png", lastModified: file.lastModified }));
      } finally {
        canvas.width = 0;
        canvas.height = 0;
        page.cleanup();
      }
    }
    return result;
  } finally {await task.destroy();}
}
export async function convertListingFile(file: File, kind: ListingMediaKind, remaining: number): Promise<File[]> {
  if(file.size<1)throw Error("Filen är tom.");
  if(file.size>LISTING_MEDIA_MAX_BYTES)throw Error("Välj en fil på högst 15 MB.");
  if (isPdf(file)) {
    if (kind !== "FLOORPLAN") throw new Error("PDF-filer kan endast läggas till som planritningar.");
    try { return await convertPdf(file, remaining); }
    catch (error) {
      if (error instanceof ListingFileValidationError) throw error;
      throw new Error("PDF-filen kunde inte läsas. Välj en giltig PDF-fil.");
    }
  }
  if(isHeic(file)) return [await convertHeic(file)];
  return [file];
}

export type ListingFileRejection = { name: string; reason: string };

export async function prepareListingFiles(additions: File[], kind: ListingMediaKind, availableSlots: number) {
  const files: File[] = [];
  const rejected: ListingFileRejection[] = [];
  for (const file of new Set(additions)) {
    const remaining = availableSlots - files.length;
    if (remaining < 1) {
      rejected.push({ name: file.name, reason: `Urvalet rymmer högst ${LISTING_MEDIA_MAX_FILES} bilder och PDF-sidor totalt.` });
      continue;
    }
    try {
      const prepared = await convertListingFile(file, kind, remaining);
      if (prepared.some(image => !(LISTING_MEDIA_MIME_TYPES as readonly string[]).includes(image.type))) {
        throw new Error("Filformatet stöds inte. Välj JPG, PNG, WebP eller AVIF.");
      }
      files.push(...prepared);
    } catch (error) {
      rejected.push({ name: file.name, reason: error instanceof Error ? error.message : "Filen kunde inte förberedas." });
    }
  }
  return { files, rejected };
}
