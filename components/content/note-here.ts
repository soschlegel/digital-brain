/** Kleine Helfer der Notizseiten (notes-pages.tsx, notes-edit-pages.tsx). */
import { notFound } from "next/navigation";

import type { ContentCtx } from "@/app/(app)/projekte/[projectSlug]/content";
import { getNote } from "@/lib/content/notes";

import { orNotFound, samePlace } from "./not-found";

export function placeOf(ctx: ContentCtx) {
  return { projectId: ctx.project.id, topicId: ctx.topic?.id ?? null };
}

/** Notiz laden; gehört sie nicht an diesen Ort → 404. */
export async function loadNoteHere(ctx: ContentCtx, noteId: string) {
  const note = await orNotFound(getNote(ctx.actor, noteId));
  if (!samePlace(note, placeOf(ctx))) notFound();
  return note;
}
