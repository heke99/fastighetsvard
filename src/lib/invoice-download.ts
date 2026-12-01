import { request } from "node:https";
import { resolvePublicWebhookTarget } from "@/lib/webhook-destination";

export const INVOICE_DOWNLOAD_LIMIT = 10;
export const INVOICE_ARCHIVE_MAX_BYTES = 4 * 1024 * 1024;
export const INVOICE_SINGLE_MAX_BYTES = 50 * 1024 * 1024;

/** Uses a pinned public TLS destination. Redirects and ambient credentials are
 * deliberately excluded, even for URLs already stored on an owned invoice. */
export async function downloadInvoicePdf(value: string, maxBytes = INVOICE_ARCHIVE_MAX_BYTES): Promise<Buffer> {
  const { url, address } = await resolvePublicWebhookTarget(value);
  return new Promise((resolve, reject) => {
    const req = request({ hostname: address, port: 443, servername: url.hostname, path: url.pathname + url.search,
      method: "GET", agent: false, rejectUnauthorized: true, signal: AbortSignal.timeout(8000),
      headers: { Host: url.hostname, Accept: "application/pdf", "Accept-Encoding": "identity" } }, res => {
      if (res.statusCode !== 200 ||
        (res.headers["content-encoding"] && res.headers["content-encoding"] !== "identity")) {
        res.destroy(); reject(new Error("invoice_pdf_unavailable")); return;
      }
      if (Number(res.headers["content-length"] ?? 0) > maxBytes) {
        res.destroy(); reject(new Error("invoice_pdf_too_large")); return;
      }
      const chunks: Buffer[] = []; let length = 0;
      res.on("data", (chunk: Buffer) => {
        length += chunk.length;
        if (length > maxBytes) { res.destroy(); reject(new Error("invoice_pdf_too_large")); return; }
        chunks.push(Buffer.from(chunk));
      });
      res.on("end", () => {
        const body = Buffer.concat(chunks);
        if (!res.complete || body.length < 8 || body.subarray(0, 5).toString("ascii") !== "%PDF-") reject(new Error("invoice_pdf_unavailable"));
        else resolve(body);
      });
      res.on("aborted", () => reject(new Error("invoice_pdf_unavailable")));
      res.on("error", () => reject(new Error("invoice_pdf_unavailable")));
    });
    req.on("error", () => reject(new Error("invoice_pdf_unavailable")));
    req.end();
  });
}

function crc32(data: Buffer) {
  let result = 0xffffffff;
  for (const byte of data) {
    result ^= byte;
    for (let bit = 0; bit < 8; bit++) result = (result >>> 1) ^ (result & 1 ? 0xedb88320 : 0);
  }
  return (result ^ 0xffffffff) >>> 0;
}

/** A bounded standard ZIP (stored method) keeps original PDF bytes unchanged. */
export function invoiceZip(files: Array<{ invoiceNumber: string; data: Buffer }>): Buffer {
  if (!files.length || files.length > INVOICE_DOWNLOAD_LIMIT) throw new Error("invoice_selection_invalid");
  const local: Buffer[] = [], central: Buffer[] = []; let offset = 0;
  files.forEach((file, index) => {
    const number = file.invoiceNumber.normalize("NFKD").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60) || "faktura";
    const name = Buffer.from(`${index + 1}-${number}.pdf`, "utf8"), checksum = crc32(file.data);
    const header = Buffer.alloc(30); header.writeUInt32LE(0x04034b50, 0); header.writeUInt16LE(20, 4); header.writeUInt16LE(0x800, 6);
    header.writeUInt16LE(33, 12); header.writeUInt32LE(checksum, 14); header.writeUInt32LE(file.data.length, 18); header.writeUInt32LE(file.data.length, 22); header.writeUInt16LE(name.length, 26);
    local.push(header, name, file.data);
    const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6); entry.writeUInt16LE(0x800, 8);
    entry.writeUInt16LE(33, 14); entry.writeUInt32LE(checksum, 16); entry.writeUInt32LE(file.data.length, 20); entry.writeUInt32LE(file.data.length, 24); entry.writeUInt16LE(name.length, 28); entry.writeUInt32LE(offset, 42);
    central.push(entry, name); offset += header.length + name.length + file.data.length;
  });
  const directory = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  const result = Buffer.concat([...local, directory, end]);
  if (result.length > INVOICE_ARCHIVE_MAX_BYTES) throw new Error("invoice_archive_too_large");
  return result;
}

export async function createInvoiceArchive<T extends { invoiceNumber: string; pdfUrl: string | null }>(
  invoices: T[],
  download: (value: string, invoice: T) => Promise<Buffer> = (value) => downloadInvoicePdf(value),
) {
  if (!invoices.length || invoices.length > INVOICE_DOWNLOAD_LIMIT) throw new Error("invoice_selection_invalid");
  const files: Array<{ invoiceNumber: string; data: Buffer }> = []; let size = 0;
  for (let index = 0; index < invoices.length; index += 2) {
    const pair = await Promise.all(invoices.slice(index, index + 2).map(async invoice => ({ invoiceNumber: invoice.invoiceNumber, data: await download(invoice.pdfUrl ?? "", invoice) })));
    for (const file of pair) { size += file.data.length; if (size > INVOICE_ARCHIVE_MAX_BYTES) throw new Error("invoice_archive_too_large"); files.push(file); }
  }
  return invoiceZip(files);
}
