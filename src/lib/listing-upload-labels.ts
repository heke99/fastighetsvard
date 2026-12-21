const number = new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 1 });

export function listingFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} byte`;
  if (bytes < 1024 ** 2) return `${number.format(bytes / 1024)} kB`;
  return `${number.format(bytes / 1024 ** 2)} MB`;
}

export function listingFileCount(count: number) {
  return `${count} ${count === 1 ? "fil" : "filer"}`;
}
