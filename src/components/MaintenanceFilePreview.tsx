"use client";

import { useEffect, useState } from "react";

export function MaintenanceFilePreview({ file }: { file: File }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return;
    const next = URL.createObjectURL(file); setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url ? <img src={url} alt={`Förhandsvisning av ${file.name}`} className="h-20 w-20 shrink-0 rounded-md object-cover" /> : <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-md bg-stone-100 text-xs font-semibold">{file.type === "application/pdf" ? "PDF" : "Bild"}</span>;
}
