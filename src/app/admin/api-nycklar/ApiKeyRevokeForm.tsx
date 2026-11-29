"use client";

import { DangerActionForm } from "@/components/admin/DangerActionForm";
import { revokeApiKeyFormAction } from "./revoke-action";

export function ApiKeyRevokeForm({ id, name }: { id: string; name: string }) {
  return <DangerActionForm
    action={revokeApiKeyFormAction}
    label="Spärra nyckeln"
    confirmTitle={`Spärra ${name}?`}
    confirmDescription="Integrationer som använder denna nyckel slutar få åtkomst. Skapa och byt till en ny nyckel först om integrationen ska fortsätta fungera."
    confirmLabel="Ja, spärra nyckeln"
    pendingLabel="Spärrar …"
    fields={{ apiKeyId: id, confirm: "yes" }}
  />;
}
