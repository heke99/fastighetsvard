// Deliberately runs outside the request process. The caller limits wall time,
// input/output and V8 heap, and passes no application environment or secrets.
// No viewer, scripting manager, canvas or document action is instantiated.
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_PAGES = 100;
const MAX_OPERATORS = 200_000;
const MAX_PAGE_POINTS = 14_400;

// The parser gets bytes, never a URL. Any attempted auxiliary network fetch
// fails closed; document JavaScript is inspected as data and rejected.
globalThis.fetch = async () => { throw new Error("network_disabled"); };
console.log = console.warn = console.error = () => {};
let task;
try {
  const chunks = [];
  let length = 0;
  for await (const chunk of process.stdin) {
    length += chunk.length;
    if (length > MAX_BYTES) throw new Error("resource_limit");
    chunks.push(chunk);
  }
  const { getDocument, AnnotationMode } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  task = getDocument({
    data: new Uint8Array(Buffer.concat(chunks)),
    stopAtErrors: true,
    maxImageSize: 16_000_000,
    canvasMaxAreaInBytes: 64_000_000,
    disableFontFace: true,
    useSystemFonts: false,
    useWorkerFetch: false,
    useWasm: false,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
    enableXfa: false,
    disableAutoFetch: true,
    disableStream: true,
    disableRange: true,
    verbosity: 0,
  });
  const doc = await task.promise;
  if (!Number.isInteger(doc.numPages) || doc.numPages < 1 || doc.numPages > MAX_PAGES) {
    throw new Error("page_limit");
  }
  const metadata = await doc.getMetadata();
  if (metadata.info.EncryptFilterName || await doc.getPermissions() !== null) throw new Error("encrypted");
  if (metadata.info.IsXFAPresent || await doc.hasJSActions()) throw new Error("active_content");
  // An agreement is a static, byte-bound document, not a carrier for unreviewed files.
  const attachments = await doc.getAttachments();
  // PDF.js versions expose attachments as either a Map or a keyed object.
  if (attachments && (attachments instanceof Map ? attachments.size : Object.keys(attachments).length) > 0) throw new Error("active_content");
  let operators = 0;
  for (let index = 1; index <= doc.numPages; index++) {
    const page = await doc.getPage(index);
    const { width, height } = page.getViewport({ scale: 1 });
    if (![width, height].every(value => Number.isFinite(value) && value > 0 && value <= MAX_PAGE_POINTS)) {
      throw new Error("page_limit");
    }
    const actions = await page.getJSActions();
    if (actions && (actions.size ?? Object.keys(actions).length) > 0) throw new Error("active_content");
    // getAttachments only covers the catalog name tree. A page may carry its
    // own embedded file, including a hidden annotation outside that tree.
    const annotations = await page.getAnnotations({ intent: "any" });
    if (annotations.some(annotation => annotation.subtype === "FileAttachment")) throw new Error("active_content");
    const ops = await page.getOperatorList({ annotationMode: AnnotationMode.DISABLE });
    operators += ops.fnArray.length;
    if (operators > MAX_OPERATORS) throw new Error("resource_limit");
    page.cleanup();
  }
  if (operators === 0) throw new Error("empty_document");
  process.stdout.write(JSON.stringify({ ok: true, pages: doc.numPages }));
} catch (error) {
  const known = ["resource_limit", "page_limit", "encrypted", "active_content", "empty_document"];
  const reason = error?.name === "PasswordException" ? "encrypted"
    : known.includes(error?.message) ? error.message : "invalid_structure";
  process.stdout.write(JSON.stringify({ ok: false, reason }));
  process.exitCode = 1;
} finally {
  await task?.destroy();
}
