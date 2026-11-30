import Image from "next/image";
import { isOptimizableListingImage, privateListingImageSources } from "@/lib/listing-image";

export function ListingPhoto({
  src,
  alt,
  sizes,
  className,
  priority = false,
}: {
  src: string;
  alt: string;
  sizes: string;
  className: string;
  priority?: boolean;
}) {
  const privateSources = privateListingImageSources(src);
  if (privateSources) {
    // The Next image cache must not outlive a listing's publication permission.
    // eslint-disable-next-line @next/next/no-img-element
    return <img {...privateSources} sizes={sizes} alt={alt} loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : "auto"} decoding="async" className={`h-full w-full ${className}`} />;
  }
  if (isOptimizableListingImage(src)) {
    return <Image src={src} alt={alt} fill sizes={sizes} priority={priority} className={className} />;
  }

  // Existing external assets stay on the original host.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} loading={priority ? "eager" : "lazy"} decoding="async" className={`h-full w-full ${className}`} />;
}
