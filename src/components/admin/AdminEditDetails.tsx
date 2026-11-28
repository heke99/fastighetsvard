import type { ActionForm as ActionFormType } from "@/components/admin/ActionForm";
import { ActionForm } from "@/components/admin/ActionForm";

export function AdminEditDetails({ id, updatedAt, action, children }: {
  id: string;
  updatedAt: string;
  action: React.ComponentProps<typeof ActionFormType>["action"];
  children: React.ReactNode;
}) {
  return (
    <details>
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-brand-700">Redigera</summary>
      <ActionForm action={action} submitLabel="Spara ändringar" className="mt-2 min-w-[260px] space-y-2">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="expectedUpdatedAt" value={updatedAt} />
        {children}
      </ActionForm>
    </details>
  );
}

export function EditTextField({ id, name, label, value, step, required }: {
  id: string;
  name: string;
  label: string;
  value?: string | number | null;
  step?: string;
  required?: boolean;
}) {
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <input id={id} name={name} defaultValue={value ?? ""} type={step ? "number" : "text"}
        min={step} step={step} required={required} className="input" />
    </div>
  );
}
