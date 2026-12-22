/**
 * Schnelleingang: Hilfen rund um das Sichern ohne Rückfrage
 * (docs/komponenten/schnelleingang.md) — „Wofür?“, Rückgängig und
 * „Woanders ablegen“. Angelegt, gelöscht und verschoben wird ausschließlich
 * über die vorhandenen Dienste (createNote/deleteNote/moveNote usw.); die
 * Rechte prüfen diese über lib/access.
 */
import { z } from "zod";

import type { Actor } from "@/lib/access";
import { deleteBookmark, getBookmark, moveBookmark } from "@/lib/bookmarks/service";
import { deleteFile, getFile, moveFile } from "@/lib/content/files";
import { bookmarkHref, fileHref, noteHref } from "@/lib/content/links";
import { deleteNote, getNote, moveNote } from "@/lib/content/notes";
import { titleFromText } from "@/lib/drops/service";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { parseTargetValue } from "@/lib/overview/service";
import { prisma } from "@/lib/prisma";

/** „Wofür?“ — freies, optionales Feld; eine Zeile. */
export const WOFUER_MAX = 200;
export const wofuerField = z
  .string()
  .max(1000)
  .transform((s) => s.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, WOFUER_MAX))
  .default("");

/** Zeile, mit der „Wofür?“ in einer Notiz steht — gut auffindbar in Suche und Text. */
export function wofuerLine(wofuer: string): string {
  return `Wofür: ${wofuer}`;
}

/**
 * Notiz aus der Schnelleingabe: Titel aus der ersten Zeile des TEXTES (nicht
 * aus „Wofür“), „Wofür: …“ als erste Zeile davor, wenn angegeben.
 */
export function captureNote(content: string, wofuer: string, fallback: string): { title: string; content: string } {
  const title = titleFromText(content, fallback);
  return { title, content: wofuer ? `${wofuerLine(wofuer)}\n\n${content}` : content };
}

/** Was die Schnelleingabe bzw. das Teilen angelegt hat (für Rückgängig, Öffnen, Woanders ablegen). */
export const CAPTURE_KINDS = ["note", "link", "file"] as const;
export type CaptureKind = (typeof CAPTURE_KINDS)[number];
export const captureRef = z.object({ kind: z.enum(CAPTURE_KINDS), id: z.string().min(1).max(100) });
export type CaptureRef = z.infer<typeof captureRef>;

/** Rückgängig nur kurz nach dem Anlegen und nur für die Person, die angelegt hat. */
export const UNDO_WINDOW_MS = 30 * 60_000;

async function rowOf(ref: CaptureRef) {
  const select = { createdById: true, createdAt: true, version: true } as const;
  switch (ref.kind) {
    case "note":
      return prisma.note.findUnique({ where: { id: ref.id }, select });
    case "link":
      return prisma.bookmark.findUnique({ where: { id: ref.id }, select });
    case "file":
      return prisma.fileEntry.findUnique({ where: { id: ref.id }, select });
  }
}

/**
 * „Rückgängig“ nach dem Sichern: löscht genau das eben Angelegte — nur
 * eigenes, nur innerhalb von 30 Minuten und (Notiz, Datei) nur, solange es
 * nicht inzwischen bearbeitet wurde. Löschen selbst über die Dienste
 * (EDITOR am Ort, Audit, Index).
 */
export async function undoCapture(actor: Actor, raw: unknown, now = new Date()): Promise<void> {
  const ref = captureRef.parse(raw);
  const row = await rowOf(ref);
  if (!row || row.createdById !== actor.userId) throw new NotFoundError("Nicht mehr vorhanden.");
  if (now.getTime() - row.createdAt.getTime() > UNDO_WINDOW_MS) throw new ValidationError("Zu spät für Rückgängig — bitte selbst löschen.");
  // Links zählen `version` auch beim Abruf der Zielseite hoch — dort ist das kein Bearbeiten.
  if (ref.kind !== "link" && row.version > 1) throw new ValidationError("Inzwischen geändert — bitte selbst löschen.");
  switch (ref.kind) {
    case "note":
      return deleteNote(actor, ref.id);
    case "link":
      return deleteBookmark(actor, ref.id);
    case "file":
      return deleteFile(actor, ref.id);
  }
}

export type CaptureItem = CaptureRef & { title: string; href: string; projectId: string; topicId: string | null; placeLabel: string };

async function placeInfo(projectId: string, topicId: string | null) {
  const [project, topic] = await Promise.all([
    prisma.project.findUnique({ where: { id: projectId }, select: { slug: true, name: true } }),
    topicId ? prisma.topic.findUnique({ where: { id: topicId }, select: { slug: true, name: true } }) : null,
  ]);
  if (!project) throw new NotFoundError();
  return { place: { projectSlug: project.slug, topicSlug: topic?.slug ?? null }, label: topic ? `${project.name} › ${topic.name}` : project.name };
}

/** Angelegtes lesen (Leserecht über die Dienste) — für die Bestätigung nach dem Teilen. */
export async function describeCapture(actor: Actor, raw: unknown): Promise<CaptureItem> {
  const ref = captureRef.parse(raw);
  switch (ref.kind) {
    case "note": {
      const n = await getNote(actor, ref.id);
      const p = await placeInfo(n.projectId, n.topicId);
      return { ...ref, title: n.title, href: noteHref(p.place, n.id), projectId: n.projectId, topicId: n.topicId, placeLabel: p.label };
    }
    case "link": {
      const b = await getBookmark(actor, ref.id);
      const p = await placeInfo(b.projectId, b.topicId);
      return { ...ref, title: b.title, href: bookmarkHref(p.place, b.id), projectId: b.projectId, topicId: b.topicId, placeLabel: p.label };
    }
    case "file": {
      const f = await getFile(actor, ref.id);
      const p = await placeInfo(f.projectId, f.topicId);
      return { ...ref, title: f.name, href: fileHref(p.place, f.id), projectId: f.projectId, topicId: f.topicId, placeLabel: p.label };
    }
  }
}

/**
 * „Woanders ablegen“: das eben Geteilte an einen anderen Ort verschieben —
 * über die Verschiebe-Dienste (EDITOR am alten UND neuen Ort, Audit, Index).
 * Dateien behalten ihren Ordner.
 */
export async function moveCaptures(actor: Actor, rawRefs: unknown, rawTarget: unknown): Promise<{ projectId: string; topicId: string | null }> {
  const refs = z.array(captureRef).min(1).max(20).parse(rawRefs);
  const to = parseTargetValue(z.string().max(210).parse(rawTarget));
  if (!to) throw new ValidationError("Bitte einen Ort wählen.");
  for (const ref of refs) {
    if (ref.kind === "note") await moveNote(actor, ref.id, to);
    else if (ref.kind === "link") await moveBookmark(actor, ref.id, to);
    else await moveFile(actor, ref.id, to);
  }
  return to;
}

/** Kurzform für Adressen: `n:<id>`, `l:<id>`, `f:<id>`. */
export function encodeCaptureRef(ref: CaptureRef): string {
  return `${ref.kind[0]}:${ref.id}`;
}

export function decodeCaptureRef(s: string): CaptureRef | null {
  const m = /^([nlf]):([A-Za-z0-9_-]{1,100})$/.exec(s);
  if (!m) return null;
  return { kind: m[1] === "n" ? "note" : m[1] === "l" ? "link" : "file", id: m[2] };
}
