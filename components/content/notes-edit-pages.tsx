/**
 * Seiten „Neue Notiz“ und „Bearbeiten“ — die einzigen Notizseiten mit dem
 * Editor. Getrennt von notes-pages.tsx, damit Liste, Ansicht und Versionen
 * seinen Code (samt Markdown-Darstellung für die Vorschau) nicht mitladen;
 * tests/content/editor-bundle.test.ts wacht darüber.
 */
import { notFound } from "next/navigation";

import type { ContentCtx } from "@/app/(app)/projekte/[projectSlug]/content";
import { createNoteAction } from "@/app/(app)/projekte/content-actions";
import { HelpLink } from "@/components/HelpLink";
import { noteHref } from "@/lib/content/links";

import { NoteEditor } from "./note-editor";
import { loadNoteHere, placeOf } from "./note-here";

export function NewNotePage({ ctx }: { ctx: ContentCtx }) {
  if (!ctx.canEdit) notFound();
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Neue Notiz</h2>
        <HelpLink to="notizEditor" />
      </div>
      <NoteEditor mode="create" place={placeOf(ctx)} action={createNoteAction.bind(null, placeOf(ctx))} cancelHref={noteHref(ctx.place)} />
    </section>
  );
}

export async function EditNotePage({ ctx, noteId }: { ctx: ContentCtx; noteId: string }) {
  const note = await loadNoteHere(ctx, noteId);
  if (!note.canEdit) notFound();
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Notiz bearbeiten</h2>
        <HelpLink to="notizEditor" />
      </div>
      <NoteEditor
        mode="edit"
        place={placeOf(ctx)}
        noteId={note.id}
        initialTitle={note.title}
        initialContent={note.content}
        version={note.version}
        viewHref={noteHref(ctx.place, note.id)}
        listHref={noteHref(ctx.place)}
      />
    </section>
  );
}
