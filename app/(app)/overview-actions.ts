"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { DuplicateBookmarkError } from "@/lib/bookmarks/service";
import { singleUrlIn } from "@/lib/bookmarks/url";
import { bookmarkHref, noteHref } from "@/lib/content/links";
import {
  createQuickBookmark,
  createQuickNote,
  createQuickTask,
  parseQuickKind,
  QUICK_NOTE_KIND_COOKIE,
  QUICK_NOTE_TARGET_COOKIE,
} from "@/lib/overview/service";
import { prisma } from "@/lib/prisma";

export type QuickNoteState = ActionState & { href?: string };

async function placeOf(where: { projectId: string; topicId: string | null }) {
  const [project, topic] = await Promise.all([
    prisma.project.findUnique({ where: { id: where.projectId }, select: { slug: true } }),
    where.topicId ? prisma.topic.findUnique({ where: { id: where.topicId }, select: { slug: true } }) : null,
  ]);
  return project ? { projectSlug: project.slug, topicSlug: topic?.slug } : null;
}

/**
 * Schnellnotiz der Übersicht: liest nur das Formular und ruft den Dienst
 * (Rechte prüft createNote bzw. createBookmark). Ist der Text genau eine
 * Adresse, wird er als Link gespeichert (Knopf „Als Link speichern“,
 * `as=link`, bzw. ohne Angabe, z. B. Strg+Enter); `as=notiz` erzwingt die
 * Notiz. Mit `art=aufgabe` (Umschalter „Notiz | Aufgabe“) wird der
 * Text eine Aufgabe in der Sammel-Notiz des Ziels (Rechte prüft createTask).
 * Merkt sich Ziel und Art als Vorauswahl.
 */
export async function quickNoteAction(_s: QuickNoteState, form: FormData): Promise<QuickNoteState> {
  let href: string | undefined;
  const target = field(form, "target");
  const kind = parseQuickKind(field(form, "art"));
  const as = field(form, "as");
  const asLink = kind === "notiz" && (as === "link" || (as !== "notiz" && singleUrlIn(field(form, "content")) !== null));
  const res = await runAction(async () => {
    const actor = await requireActor();
    if (kind === "aufgabe") {
      const r = await createQuickTask(actor, { target, text: field(form, "content") });
      href = r.task.href;
      return { message: r.createdNote ? "Aufgabe angelegt (neue Notiz „Aufgaben“)." : "Aufgabe angelegt." };
    }
    if (asLink) {
      try {
        const b = await createQuickBookmark(actor, { target, url: field(form, "content"), title: field(form, "title") });
        const place = await placeOf(b);
        if (place) href = bookmarkHref(place, b.id);
        return { message: `Als Link gespeichert: „${b.title}“.` };
      } catch (err) {
        if (!(err instanceof DuplicateBookmarkError)) throw err;
        // Nicht doppelt anlegen, sondern den vorhandenen Link anbieten.
        const b = await prisma.bookmark.findUnique({ where: { id: err.existing.id }, select: { id: true, projectId: true, topicId: true } });
        const place = b ? await placeOf(b) : null;
        if (b && place) href = bookmarkHref(place, b.id);
        throw err;
      }
    }
    const note = await createQuickNote(actor, { target, title: field(form, "title"), content: field(form, "content") });
    const place = await placeOf(note);
    if (place) href = noteHref(place, note.id);
    return { message: `Notiz „${note.title}“ angelegt.` };
  });
  if (res.ok) {
    const jar = await cookies();
    jar.set(QUICK_NOTE_TARGET_COOKIE, target, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
    jar.set(QUICK_NOTE_KIND_COOKIE, kind, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
    revalidatePath("/");
    revalidatePath("/projekte", "layout");
    if (kind === "aufgabe") revalidatePath("/aufgaben");
  }
  return { ...res, href };
}
