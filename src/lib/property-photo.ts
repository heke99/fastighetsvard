export const PROPERTY_PHOTO_MAX_BYTES = 4 * 1024 * 1024;
export const PROPERTY_PHOTO_BUCKET = "listing-media";
export const propertyPhotoToken = /^[a-f0-9-]{36}$/;
export const propertyPhotoId = /^[a-zA-Z0-9_-]{1,128}$/;

export function propertyPhotoPath(id: string, token: string) {
  return `/api/media/fastighet/${id}/${token}`;
}

export function propertyPhotoStorageKey(id: string, token: string) {
  return `property-photos/${id}/${token}`;
}
