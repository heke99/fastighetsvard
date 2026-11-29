import { APPLICATION_PROCESS_STEPS, applicationProcessStage } from "@/lib/application-progress";
import type { ApplicationStatus } from "@/lib/database-types";

export function ApplicationProgress({ status }: { status: ApplicationStatus }) {
  const current = applicationProcessStage(status);
  return <section className="card space-y-3 p-5" aria-label="Ansökans process">
    <h2 className="font-semibold">Ansökans process</h2>
    <ol className="grid gap-2 sm:grid-cols-5">{APPLICATION_PROCESS_STEPS.map((step, index) => <li key={step} aria-current={current === index ? "step" : undefined} className={`flex items-center gap-2 rounded-lg border p-3 text-sm ${current === index ? "border-brand-500 bg-brand-50 font-semibold text-brand-900" : "border-stone-200 text-stone-600"}`}><span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white">{index + 1}</span><span>{step}{current === index && <span className="block text-xs">Nuvarande steg</span>}</span></li>)}</ol>
    <p className="text-sm text-stone-600">{current === null ? "Ansökan är avslutad. Inget steg väntar på behandling." : "Markeringen visar nuvarande steg. En visning behöver inte ingå i varje uthyrning, och granskningen kan behöva kompletteras."}</p>
  </section>;
}
