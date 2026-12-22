"use client";

import { useEffect, useState } from "react";
import type { TenantImportProgress } from "@/lib/tenant-import-progress";
import { ImportWizard } from "./ImportWizard";
import { ImportJobProgress, ImportPersonAccess } from "./ImportJobProgress";

/** The import is an interactive client workflow. Keep its action-state forms out
 * of the initial HTML; mount them only after the stable shell has hydrated. */
export function ImportInteractive({ selectedJob, canReadPersons }: { selectedJob?: TenantImportProgress; canReadPersons: boolean }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return <p className="card p-5 text-sm text-stone-600" role="status">Importverktyget laddas…</p>;
  return <ImportPersonAccess.Provider value={canReadPersons}>
    {selectedJob && <ImportJobProgress key={[selectedJob.id, selectedJob.successRows, selectedJob.errorRows, selectedJob.skippedRows].join(":")} initialJob={selectedJob} />}
    <ImportWizard key={selectedJob?.id ?? "new"} reviewJob={selectedJob} />
  </ImportPersonAccess.Provider>;
}
