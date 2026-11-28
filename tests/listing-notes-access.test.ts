import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { NotesPanel } from "@/components/admin/NotesPanel";

vi.mock("@/app/admin/actions", () => ({
  createNoteAction: vi.fn(),
  deleteNoteAction: vi.fn(),
}));

afterEach(() => vi.unstubAllGlobals());

it.each([false, true])("renders listing notes with write permission %s", (canWrite) => {
  vi.stubGlobal("React", React);
  const notes = [{
    id: "note-1",
    body: "Visning bokad med förvaltaren",
    createdAt: "2026-11-28T10:00:00Z",
    updatedAt: "2026-11-28T10:00:00Z",
    author: { name: "Förvaltare" },
  }] as React.ComponentProps<typeof NotesPanel>["notes"];
  const html = renderToStaticMarkup(React.createElement(NotesPanel, {
    entityType: "LISTING", entityId: "listing-1", notes, canWrite,
  }));
  expect(html).toContain(notes[0].body);
  expect(html.includes("Spara anteckning")).toBe(canWrite);
  expect(html.includes("Ta bort")).toBe(canWrite);
});
