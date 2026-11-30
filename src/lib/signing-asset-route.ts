export function validSigningId(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
}
export function validSigningAssetRoute(contractId: string, versionId: string, index: string) {
  return validSigningId(contractId) && validSigningId(versionId) && /^[0-4]$/.test(index);
}
export function signingAssetDisposition(name: string) {
  const clean = Array.from(name.replace(/[\u0000-\u001f\u007f]/g, "_").trim()).slice(0, 180).join("") || "avtal.pdf";
  const encoded = encodeURIComponent(clean.toWellFormed()).replace(/['()*]/g, char => "%" + char.charCodeAt(0).toString(16).toUpperCase());
  return "attachment; filename*=UTF-8''" + encoded;
}
