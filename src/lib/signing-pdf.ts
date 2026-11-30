import "server-only";
import { execFile } from "node:child_process";
import path from "node:path";

export const MAX_SIGNING_SOURCE_BYTES = 4 * 1024 * 1024;
const PARSER_TIMEOUT_MS = 8_000;

export async function validateSigningPdf(bytes: Buffer, mimeType: string, name: string): Promise<void> {
  const label = name.replace(/[^\p{L}\p{N} ._-]/gu, "_").trim().slice(0, 180) || "PDF-filen";
  const invalid = () => new Error(`${label}: filen måste vara en läsbar PDF med minst en sida, utan kryptering eller aktivt innehåll.`);
  if (mimeType !== "application/pdf" || bytes.length < 1 || bytes.length > MAX_SIGNING_SOURCE_BYTES ||
      !/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/u.test(bytes.subarray(0, 10).toString("latin1")) ||
      !/(?:^|[\r\n])%%EOF[\x00\t\n\f\r ]*$/u.test(bytes.subarray(-1024).toString("latin1"))) {
    throw invalid();
  }
  await new Promise<void>((resolve, reject) => {
    const child = execFile(process.execPath, [
      "--max-old-space-size=128", "--max-semi-space-size=8", "--disallow-code-generation-from-strings",
      "--experimental-permission",
      `--allow-fs-read=${path.join(process.cwd(), "scripts/validate-signing-pdf.mjs")}`,
      `--allow-fs-read=${path.join(process.cwd(), "node_modules/pdfjs-dist")}`,
      path.join(process.cwd(), "scripts/validate-signing-pdf.mjs"),
    ], {
      timeout: PARSER_TIMEOUT_MS, killSignal: "SIGKILL", maxBuffer: 16 * 1024,
      env: { NODE_ENV: "production" }, windowsHide: true,
    }, (error, stdout) => {
      if (error) return reject(invalid());
      try {
        const result = JSON.parse(stdout) as { ok?: boolean; pages?: number };
        if (result.ok === true && Number.isInteger(result.pages) && result.pages! > 0 && result.pages! <= 100) return resolve();
      } catch { /* Invalid or truncated parser output fails closed. */ }
      reject(invalid());
    });
    // A timeout or parse failure may close stdin while the bounded buffer is
    // still being written. The exec callback owns the final error result.
    child.stdin?.on("error", () => {});
    child.stdin?.end(bytes);
  });
}
