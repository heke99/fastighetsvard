import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { resolve } from "node:path";
import sharp from "sharp";

const root = resolve("public/hero");
const photos = JSON.parse(await readFile("src/lib/home-photos.json", "utf8"));
await mkdir(root, { recursive: true });

async function download(photo) {
  // Wikimedia's original-file URL is deterministic from the UTF-8 filename.
  const hash = createHash("md5").update(photo.file).digest("hex");
  const url = "https://upload.wikimedia.org/wikipedia/commons/" + hash[0] + "/" + hash.slice(0, 2) + "/" + encodeURIComponent(photo.file);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, { redirect: "error", headers: { "User-Agent": "FaddeBoPhotoBuild/1.0 (https://www.faddebo.se/kontakt; info@faddebo.se)", "Accept": "image/jpeg" }, signal: AbortSignal.timeout(45000) });
      if (!response.ok || !response.headers.get("content-type")?.includes("image/jpeg")) throw Error("HTTP " + response.status + " or unexpected content type");
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > 16 * 1024 * 1024 || bytes.length < 1024) throw Error("invalid photo size");
      const metadata = await sharp(bytes, { limitInputPixels: 40_000_000 }).metadata();
      if (metadata.format !== "jpeg" || metadata.width !== photo.width || metadata.height !== photo.height) throw Error("original photo dimensions changed");
      return bytes;
    } catch (error) {
      if (attempt === 2) throw Error(photo.name + ": " + error.message);
      await new Promise(resolve => setTimeout(resolve, 1500 * (attempt + 1)));
    }
  }
}
let mobileBytes = (await readFile("src/app/icon.png")).length;
for (const photo of photos) {
  const bytes = await download(photo);
  for (const width of [480, 800, 1600]) {
    const filename = resolve(root, photo.key + "-" + width + ".webp");
    // Mobile tiles are about 195 × 343 CSS pixels on a 390px phone.
    const mobile = width === 480;
    const result = await sharp(bytes, { limitInputPixels: 40_000_000 }).rotate()
      .resize({ width, height: mobile ? 720 : undefined, fit: "cover", withoutEnlargement: true })
      .webp({ quality: mobile ? 76 : 82, effort: 5 }).toBuffer();
    const metadata = await sharp(result).metadata();
    if (metadata.format !== "webp" || !metadata.width || metadata.width > width || result.length > 900000) throw Error("invalid optimized image: " + photo.key);
    if (mobile) {
      if (metadata.width !== 480 || metadata.height !== 720) throw Error("invalid mobile image: " + photo.key);
      mobileBytes += result.length;
    }
    await writeFile(filename + ".tmp", result);
    await rename(filename + ".tmp", filename);
    console.log(photo.key + " " + metadata.width + "x" + metadata.height + " " + result.length + " bytes");
  }
}
await writeFile(resolve(root,"credits.json"),JSON.stringify(photos.map(photo=>({...photo,source:"https://commons.wikimedia.org/wiki/File:"+encodeURIComponent(photo.file),licenseUrl:"https://creativecommons.org/licenses/"+photo.licensePath+"/",modifications:"Scaled and encoded as WebP; center crop for mobile and display crop."})),null,2)+"\n");
if (mobileBytes > 250_000) throw Error("Mobile homepage images and icon exceed 250 kB: " + mobileBytes);
