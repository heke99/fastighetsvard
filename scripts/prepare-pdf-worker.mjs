import { copyFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
const dir = resolve("public/pdf-worker");
mkdirSync(dir,{recursive:true});
// Always copy the worker from the same pinned package used by the browser API.
copyFileSync(resolve("node_modules/pdfjs-dist/build/pdf.worker.min.mjs"),resolve(dir,"pdf.worker.min.mjs"));
