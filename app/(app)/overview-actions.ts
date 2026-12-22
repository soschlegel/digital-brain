"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { DuplicateBookmarkError } from "@/lib/bookmarks/service";
import { singleUrlIn } from "@/lib/bookmarks/url";
import { captureNote, decodeCaptureRef, encodeCaptureRef, undoCapture, wofuerField } from "@/lib/capture/service";
import { startVoiceNote } from "@/lib/capture/voice";
import { bookmarkHref, fileHref, noteHref } from "@/lib/content/links";
import { ValidationError } from "@/lib/errors";
import {
  createQuickBookmark,
  createQuickNote,
  createQuickTask,
  parseQuickKind,
  QUICK_NOTE_KIND_COOKIE,
  QUICK_NOTE_TARGET_COOKIE,
} from "@/lib/overview/service";
import { prisma } from "@/lib/prisma";

export type QuickNoteState = ActionState & {
  href?: string;
  /** „Projekt › Topic“ des Angelegten (Meldung „Gesichert in …“). */
  placeLabel?: string;
  /** Für „Rückgängig“: was angelegt wurde (`n:<id>`, `l:<id>`), nur bei neu Angelegtem. */
  undo?: string;
  /** Neu angelegte Notiz bzw. Link — für den Hinweis „Ähnlich: …“ (components/overview/similar-hint.tsx). */
  created?: { type: "NOTE" | "BOOKMARK"; id: string };
};

async function placeOf(where: { projectId: string; topicId: string | null }) {
  const [project, topic] = await Promise.all([
    prisma.project.findUnique({ where: { id: where.projectId }, select: { slug: true, name: true } }),
    where.topicId ? prisma.topic.findUnique({ where: { id: where.topicId }, select: { slug: true, name: true } }) : null,
  ]);
  return project ? { projectSlug: project.slug, topicSlug: topic?.slug, label: topic ? `${project.name} › ${topic.name}` : project.name } : null;
}

/**
 * Schnellnotiz der Übersicht: liest nur das Formular und ruft den Dienst
 * (Rechte prüft createNote bzw. createBookmark). Ist der Text genau eine
 * Adresse, wird er als Link gespeichert (Knopf „Als Link speichern“,
 * `as=link`, bzw. ohne Angabe, z. B. Strg+Enter); `as=notiz` erzwingt die
 * Notiz. Mit `art=aufgabe` (Umschalter „Notiz | Aufgabe“) wird der
 * Text eine Aufgabe in der Sammel-Notiz des Ziels (Rechte prüft createTask).
 * Merkt sich Ziel und Art als Vorauswahl.
 *
 * Schnelleingang: „Wofür?“ (`wofuer`, optional) steht bei einer Notiz als
 * erste Zeile „Wofür: …“ davor (der Titel kommt weiter aus dem Text), bei
 * einem Link in der Beschreibung. Die Antwort nennt den Ort und — für
 * „Rückgängig“ — das Angelegte.
 */
export async function quickNoteAction(_s: QuickNoteState, form: FormData): Promise<QuickNoteState> {
  let href: string | undefined;
  const target = field(form, "target");
  const kind = parseQuickKind(field(form, "art"));
  const as = field(form, "as");
  const asLink = kind === "notiz" && (as === "link" || (as !== "notiz" && singleUrlIn(field(form, "content")) !== null));
  let placeLabel: string | undefined;
  let undo: string | undefined;
  let created: QuickNoteState["created"];
  const wofuer = wofuerField.parse(field(form, "wofuer"));
  const res = await runAction(async () => {
    const actor = await requireActor();
    if (kind === "aufgabe") {
      const r = await createQuickTask(actor, { target, text: field(form, "content") });
      href = r.task.href;
      placeLabel = (await placeOf(r.task))?.label;
      return { message: r.createdNote ? "Aufgabe angelegt (neue Notiz „Aufgaben“)." : "Aufgabe angelegt." };
    }
    if (asLink) {
      try {
        const b = await createQuickBookmark(actor, { target, url: field(form, "content"), title: field(form, "title"), description: wofuer });
        const place = await placeOf(b);
        if (place) href = bookmarkHref(place, b.id);
        placeLabel = place?.label;
        undo = encodeCaptureRef({ kind: "link", id: b.id });
        created = { type: "BOOKMARK", id: b.id };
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
    const content = field(form, "content");
    // Mit „Wofür“: Titel aus dem Text, nicht aus der vorangestellten Zeile.
    const captured = wofuer ? captureNote(content, wofuer, "Schnellnotiz") : null;
    const note = await createQuickNote(actor, { target, title: field(form, "title") || captured?.title || "", content: captured?.content ?? content });
    const place = await placeOf(note);
    if (place) href = noteHref(place, note.id);
    placeLabel = place?.label;
    undo = encodeCaptureRef({ kind: "note", id: note.id });
    created = { type: "NOTE", id: note.id };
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
  return { ...res, href, placeLabel: res.ok ? placeLabel : undefined, undo: res.ok ? undo : undefined, created: res.ok ? created : undefined };
}

/** „Rückgängig“ in der Meldung nach dem Sichern (nur eigenes, frisch Angelegtes — lib/capture/service.ts). */
export async function undoCaptureAction(encoded: string): Promise<ActionState> {
  const ref = decodeCaptureRef(encoded);
  const res = await runAction(async () => {
    if (!ref) throw new ValidationError("Unbekannter Eintrag.");
    await undoCapture(await requireActor(), ref);
    return { message: "Rückgängig gemacht." };
  });
  if (res.ok) {
    revalidatePath("/");
    revalidatePath("/projekte", "layout");
  }
  return res;
}

export type VoiceNoteState = ActionState & { href?: string; placeLabel?: string };

/**
 * Sprachnotiz: Die Aufnahme ist schon über den Datei-Upload am Ort; hier
 * wird die vorhandene Transkription angestoßen und die Notiz vorgemerkt
 * (lib/capture/voice.ts). Scheitert das, bleibt die Datei — die Meldung sagt es.
 */
export async function startVoiceNoteAction(input: { fileId: string; wofuer: string }): Promise<VoiceNoteState> {
  let href: string | undefined;
  let placeLabel: string | undefined;
  const res = await runAction(async () => {
    const actor = await requireActor();
    await startVoiceNote(actor, input);
    const f = await prisma.fileEntry.findUnique({ where: { id: input.fileId }, select: { id: true, projectId: true, topicId: true } });
    const place = f ? await placeOf(f) : null;
    if (f && place) href = fileHref(place, f.id);
    placeLabel = place?.label;
  });
  if (res.ok) revalidatePath("/");
  return { ...res, href, placeLabel };
}
