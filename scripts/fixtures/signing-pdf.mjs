// Synthetic, deterministic one-page PDF used by unit and disposable E2E tests.
export function createSigningPdfFixture(text = "FaddeBo signing fixture", options = {}) {
  const content = options.blank ? "" : `BT /F1 12 Tf 40 760 Td (${text.replace(/[()\\]/g, "\\$&")}) Tj ET\n`;
  const pages = options.empty ? "" : "3 0 R";
  const embeddedRef = options.script ? 7 : 6;
  const hasEmbeddedFile = options.embedded || options.fileAttachment;
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R${options.script ? " /OpenAction 6 0 R" : ""}${options.embedded ? ` /Names << /EmbeddedFiles << /Names [(fixture.txt) ${embeddedRef} 0 R] >> >>` : ""} >>`,
    `<< /Type /Pages /Kids [${pages}] /Count ${options.empty ? 0 : 1} >>`,
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R${options.fileAttachment ? ` /Annots [${embeddedRef + 2} 0 R]` : ""} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}endstream`,
    ...(options.script ? ["<< /S /JavaScript /JS (app.alert\\(1\\)) >>"] : []),
    ...(hasEmbeddedFile ? [`<< /Type /Filespec /F (fixture.txt) /EF << /F ${embeddedRef + 1} 0 R >> >>`, "<< /Type /EmbeddedFile /Length 4 >>\nstream\ntest\nendstream"] : []),
    ...(options.fileAttachment ? [`<< /Type /Annot /Subtype /FileAttachment /Rect [20 20 40 40] /FS ${embeddedRef} 0 R /F ${options.hiddenAttachment ? 2 : 0} >>`] : []),
  ];
  let pdf = "%PDF-1.7\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  pdf += offsets.slice(1).map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}
