"use client";

import { ActionForm } from "@/components/admin/ActionForm";
import { CopyValue } from "@/components/ui/CopyValue";
import { createConnectionAction } from "../actions";

export function ConnectionCreateForm() {
  return <ActionForm action={createConnectionAction} submitLabel="Skapa demokoppling" renderResult={data => typeof data.webhookSecret === "string" ? <div className="space-y-2 rounded-lg border border-stone-200 p-3"><p className="text-sm">Kopiera webhook-hemligheten nu och förvara den säkert. Den visas bara vid skapandet.</p><CopyValue value={data.webhookSecret} label="Webhook-hemlighet" /></div> : null}>
    <div><label htmlFor="connection-provider" className="label">Bokföringsleverantör</label><select id="connection-provider" name="provider" required className="input"><option value="mock">Demo – lokala testuppgifter</option></select></div>
    <p className="text-sm text-stone-600">Demokopplingen behöver inga inloggningsuppgifter. Fortnox, Visma, Björn Lundén och Business Central är inte anslutningsbara i den här installationen.</p>
    <div><label htmlFor="connection-name" className="label">Anslutningens namn</label><input id="connection-name" name="name" required maxLength={200} className="input" placeholder="Till exempel intern demonstration" /></div>
  </ActionForm>;
}
