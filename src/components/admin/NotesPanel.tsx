"use client";

import { ActionForm } from "@/components/admin/ActionForm";
import { DangerActionForm } from "@/components/admin/DangerActionForm";
import { createNoteAction, deleteNoteAction } from "@/app/admin/actions";
import type { NoteEntityType, NoteRecord } from "@/lib/repositories/notes";

import { formatViewingDateTime as formatTimestamp } from "@/lib/viewing-time";

function DeleteNoteButton({ noteId }: { noteId: string }) {
  return <DangerActionForm
    action={deleteNoteAction}
    label="Ta bort anteckning"
    confirmTitle="Ta bort den interna anteckningen?"
    confirmDescription="Anteckningen tas bort från denna vy. Kontrollera att uppgifterna inte längre behövs."
    fields={{ noteId }}
  />;
}

/**
 * Interna anteckningar för ett domänobjekt. Anteckningarna är alltid interna
 * och visas aldrig i hyresgäst- eller sökandeportalen.
 */
export function NotesPanel({
  entityType,
  entityId,
  notes,
  canWrite,
  heading = "Interna anteckningar",
}: {
  entityType: NoteEntityType;
  entityId: string;
  notes: NoteRecord[];
  canWrite: boolean;
  heading?: string;
}) {
  const fieldId = `note-${entityType}-${entityId}`;

  return (
    <section aria-label={heading} className="space-y-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">{heading}</h3>

      {notes.length === 0 ? (
        <p className="text-sm text-stone-500">
          Inga anteckningar ännu.{canWrite ? " Skriv den första nedan." : ""}
        </p>
      ) : (
        <ul className="space-y-2">
          {notes.map((note) => (
            <li key={note.id} className="rounded-lg border border-stone-200 bg-white p-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <p className="min-w-0 flex-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm text-stone-800">{note.body}</p>
                {canWrite && <DeleteNoteButton noteId={note.id} />}
              </div>
              <p className="mt-2 text-xs text-stone-500">
                {note.author?.name ?? "Okänd användare"} · {formatTimestamp(note.createdAt)}
                {note.updatedAt !== note.createdAt ? ` · redigerad ${formatTimestamp(note.updatedAt)}` : ""}
              </p>
            </li>
          ))}
        </ul>
      )}

      {canWrite && (
        <ActionForm action={createNoteAction} submitLabel="Spara anteckning" className="space-y-2">
          <input type="hidden" name="entityType" value={entityType} />
          <input type="hidden" name="entityId" value={entityId} />
          <label htmlFor={fieldId} className="sr-only">Ny anteckning</label>
          <textarea
            id={fieldId}
            name="body"
            rows={3}
            required
            maxLength={8000}
            className="input"
            placeholder="Intern anteckning – visas aldrig för hyresgäst eller sökande."
          />
        </ActionForm>
      )}
    </section>
  );
}
