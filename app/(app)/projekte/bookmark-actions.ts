"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { refetchBookmark } from "@/lib/bookmarks/fetch";
import { createBookmark, deleteBookmark, DuplicateBookmarkError, moveBookmark, updateBookmark } from "@/lib/bookmarks/service";
import { bookmarkTranscriptToNote, fetchBookmarkTranscript } from "@/lib/bookmarks/transcript";
import { bookmarkHref } from "@/lib/content/links";
import { parseMoveTargetField } from "@/lib/content/move";
import { referenceHref } from "@/lib/content/reference-parse";
import { ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

/**
 * Server Actions der Links-Seiten: lesen nur das Formular und rufen die
 * Dienste (lib/bookmarks/service.ts). Rechte prüfen die Dienste.
 */

export type BookmarkFormState = ActionState & {
  /** Gleiche Adresse ist am Ort schon gespeichert: Link zum vorhandenen Eintrag. */
  duplicate?: { href: string; title: string };
};

async function bookmarkPath(bookmarkId: string): Promise<string> {
  const b = await prisma.bookmark.findUnique({ where: { id: bookmarkId }, select: { project: { select: { slug: true } }, topic: { select: { slug: true } } } });
  return b ? bookmarkHref({ projectSlug: b.project.slug, topicSlug: b.topic?.slug }, bookmarkId) : "/projekte";
}

/** Gebundene Rücksprungadresse nur innerhalb der App (kein offener Redirect). */
function safeReturn(path: string): string {
  return /^\/projekte\/[^/\\]/.test(path) ? path : "/projekte";
}

/** Schnelles Anlegen über der Liste: Adresse genügt; bleibt auf der Liste. */
export async function createBookmarkAction(place: { projectId: string; topicId: string | null }, _s: BookmarkFormState, form: FormData): Promise<BookmarkFormState> {
  let duplicate: BookmarkFormState["duplicate"];
  const res = await runAction(async () => {
    try {
      const b = await createBookmark(await requireActor(), {
        projectId: place.projectId,
        topicId: place.topicId,
        url: field(form, "url"),
        title: field(form, "title"),
        description: field(form, "description"),
        allowDuplicate: field(form, "allowDuplicate") === "1",
      });
      return { message: `Link „${b.title}“ gespeichert.` };
    } catch (err) {
      if (err instanceof DuplicateBookmarkError) duplicate = { href: await bookmarkPath(err.existing.id), title: err.existing.title };
      throw err;
    }
  });
  if (res.ok) revalidatePath("/projekte", "layout");
  return { ...res, duplicate };
}

export async function updateBookmarkAction(bookmarkId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const base = Number(field(form, "baseVersion"));
  const res = await runAction(async () => {
    const r = await updateBookmark(await requireActor(), bookmarkId, {
      url: field(form, "url"),
      title: field(form, "title"),
      description: field(form, "description"),
      baseVersion: Number.isInteger(base) && base > 0 ? base : undefined,
    });
    return { message: r.changed ? "Gespeichert." : "Keine Änderung." };
  });
  if (res.ok) revalidatePath("/projekte", "layout");
  return res;
}

/**
 * „Titelvorschlag übernehmen“: leerer Titel heißt im Dienst „automatisch
 * wählen“ — derselbe Vorschlag, der angezeigt wurde, und der Titel gilt
 * wieder als automatisch (ein späterer Abruf darf ihn verbessern).
 * `baseVersion` verhindert, dass eine zwischenzeitliche Änderung verloren geht.
 */
export async function applySuggestedTitleAction(bookmarkId: string, baseVersion: number, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    const r = await updateBookmark(await requireActor(), bookmarkId, { title: "", baseVersion });
    return { message: r.changed ? "Titel übernommen." : "Keine Änderung." };
  });
  if (res.ok) revalidatePath("/projekte", "layout");
  return res;
}

/** „Neu abrufen“: Zielseite erneut abrufen (EDITOR, nur bei eingeschaltetem Abruf). */
export async function refetchBookmarkAction(bookmarkId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await refetchBookmark(await requireActor(), bookmarkId);
    return { message: "Abruf eingereiht." };
  });
  if (res.ok) revalidatePath("/projekte", "layout");
  return res;
}

/**
 * „Transkript von YouTube holen“ (EDITOR, Schalter „Links abrufen“ an).
 * Feld `track` = gewählte Spur, leer = Vorgabe. Ein gescheiterter Abruf ist
 * gespeichert und erscheint zusätzlich als Fehlermeldung am Knopf.
 */
export async function fetchBookmarkTranscriptAction(bookmarkId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const r = await fetchBookmarkTranscript(await requireActor(), bookmarkId, { trackId: field(form, "track") || null });
    if (!r.ok) throw new ValidationError(r.message);
    return { message: `Transkript geholt (${r.language}${r.kind === "AUTO" ? ", automatisch erzeugt" : ""}).` };
  });
  revalidatePath("/projekte", "layout");
  return res;
}

/** „Als Notiz übernehmen“: Notiz am Ort des Links anlegen und öffnen. */
export async function bookmarkTranscriptToNoteAction(bookmarkId: string, _s: ActionState): Promise<ActionState> {
  let target: string | null = null;
  const res = await runAction(async () => {
    const note = await bookmarkTranscriptToNote(await requireActor(), bookmarkId);
    target = referenceHref({ type: "NOTE", id: note.noteId });
  });
  if (target) redirect(target);
  return res;
}

export async function moveBookmarkAction(bookmarkId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    const target = field(form, "target");
    await moveBookmark(await requireActor(), bookmarkId, target ? parseMoveTargetField(target) : { topicId: field(form, "topicId") || null });
  });
  if (!res.ok) return res;
  revalidatePath("/projekte", "layout");
  redirect(await bookmarkPath(bookmarkId));
}

export async function deleteBookmarkAction(bookmarkId: string, listPath: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await deleteBookmark(await requireActor(), bookmarkId);
  });
  if (!res.ok) return res;
  revalidatePath("/projekte", "layout");
  redirect(safeReturn(listPath));
}
