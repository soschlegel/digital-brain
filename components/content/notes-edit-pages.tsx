/**
 * Seiten „Neue Notiz“ und „Bearbeiten“ — die einzigen Notizseiten mit dem
 * Editor. Getrennt von notes-pages.tsx, damit Liste, Ansicht und Versionen
 * seinen Code (samt Markdown-Darstellung für die Vorschau) nicht mitladen;
 * tests/content/editor-bundle.test.ts wacht darüber.
 */
import { notFound } from "next/navigation";

import type { ContentCtx } from "@/app/(app)/projekte/[projectSlug]/content";
import { createNoteAction } from "@/app/(app)/projekte/content-actions";
import { PublicTopicNoticeAt } from "@/components/shares/public-topic-notice-at";
import { noteHref } from "@/lib/content/links";

import { NoteEditor } from "./note-editor";
import { placeOf } from "./not-found";
import { loadNoteHere } from "./note-here";

// data-editor-head: Am Handy schrumpft der Kopf auf den Namen des Orts — ohne Rücksprung,
// Reiter und Überschrift (sie bleibt für Screenreader); hinaus führen „Fertig“ bzw. „Abbrechen“.
export function NewNotePage({ ctx }: { ctx: ContentCtx }) {
  if (!ctx.canEdit) notFound();
  return (
    <section className="flex flex-col gap-3" data-compact-head data-editor-head>
      <h2 className="text-lg font-semibold max-sm:sr-only">Neue Notiz</h2>
      <NoteEditor
        mode="create"
        place={placeOf(ctx)}
        action={createNoteAction.bind(null, placeOf(ctx))}
        cancelHref={noteHref(ctx.place)}
        notice={<PublicTopicNoticeAt topicId={placeOf(ctx).topicId} />}
      />
    </section>
  );
}

export async function EditNotePage({ ctx, noteId }: { ctx: ContentCtx; noteId: string }) {
  const note = await loadNoteHere(ctx, noteId);
  if (!note.canEdit) notFound();
  return (
    <section className="flex flex-col gap-3" data-compact-head data-editor-head>
      <h2 className="text-lg font-semibold max-sm:sr-only">Notiz bearbeiten</h2>
      <NoteEditor
        mode="edit"
        place={placeOf(ctx)}
        noteId={note.id}
        initialTitle={note.title}
        initialContent={note.content}
        version={note.version}
        viewHref={noteHref(ctx.place, note.id)}
        listHref={noteHref(ctx.place)}
        publicNotice={<PublicTopicNoticeAt topicId={note.topicId} edit />}
      />
    </section>
  );
}
