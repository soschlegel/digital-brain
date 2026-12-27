"use server";

import type { ChunkSourceType } from "@/lib/generated/prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { deleteFile, moveFile, renameFile } from "@/lib/content/files";
import { fileHref, noteHref } from "@/lib/content/links";
import { parseMoveTargetField } from "@/lib/content/move";
import { moveNoteWithAttachments } from "@/lib/content/move-many";
import { leftAttachmentsQuery } from "@/lib/content/move-text";
// Bearbeiten speichert der Editor über PUT /api/notizen/<id> (automatisch und explizit).
import { createNote, deleteNote, restoreNoteVersion, setNoteChecklist } from "@/lib/content/notes";
import { prisma } from "@/lib/prisma";
import { reindexSource } from "@/lib/rag/indexing";

/**
 * Server Actions der Inhaltsseiten: lesen nur das Formular und rufen die
 * Dienste (lib/content, lib/rag). Rechte prüfen die Dienste.
 */

async function notePath(noteId: string): Promise<string> {
  const n = await prisma.note.findUnique({ where: { id: noteId }, select: { project: { select: { slug: true } }, topic: { select: { slug: true } } } });
  return n ? noteHref({ projectSlug: n.project.slug, topicSlug: n.topic?.slug }, noteId) : "/projekte";
}

async function filePath(fileId: string): Promise<string> {
  const f = await prisma.fileEntry.findUnique({ where: { id: fileId }, select: { project: { select: { slug: true } }, topic: { select: { slug: true } } } });
  return f ? fileHref({ projectSlug: f.project.slug, topicSlug: f.topic?.slug }, fileId) : "/projekte";
}

/** Gebundene Rücksprungadresse nur innerhalb der App (kein offener Redirect). */
function safeReturn(path: string): string {
  // Erlaubt: Seiten unter /projekte/… und die Notizen-Ansicht /notizen[?…].
  return /^\/projekte\/[^/\\]/.test(path) || /^\/notizen(?:$|\?)/.test(path) ? path : "/projekte";
}

/**
 * Ziel aus der Auswahl `target` (`<projektId>|<topicId>`, MoveForm); ältere
 * Formulare ohne JavaScript-Stand schicken noch `topicId` (gleiches Projekt).
 */
function moveTargetOf(form: FormData): { projectId?: string; topicId: string | null } {
  const target = field(form, "target");
  if (target) return parseMoveTargetField(target);
  return { topicId: field(form, "topicId") || null };
}

// ---------------------------------------------------------------------------
// Notizen
// ---------------------------------------------------------------------------

export async function createNoteAction(place: { projectId: string; topicId: string | null }, _s: ActionState, form: FormData): Promise<ActionState> {
  let target = "";
  const res = await runAction(async () => {
    const note = await createNote(await requireActor(), {
      projectId: place.projectId,
      topicId: place.topicId,
      title: field(form, "title"),
      content: field(form, "content"),
    });
    target = await notePath(note.id);
  });
  if (!res.ok) return res;
  revalidatePath("/projekte", "layout");
  redirect(target);
}

export async function deleteNoteAction(noteId: string, listPath: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await deleteNote(await requireActor(), noteId);
  });
  if (!res.ok) return res;
  revalidatePath("/projekte", "layout");
  redirect(safeReturn(listPath));
}

/** `announced`: Anhänge, deren Mitwandern das Formular angekündigt hat. */
export async function moveNoteAction(noteId: string, announced: string[], _s: ActionState, form: FormData): Promise<ActionState> {
  let left: string[] = [];
  const res = await runAction(async () => {
    const promised = new Set(z.array(z.string().max(100)).parse(announced));
    // Eigene Anhänge wandern mit, wie beim Sammel-Verschieben.
    const { failed, shared } = await moveNoteWithAttachments(await requireActor(), noteId, moveTargetOf(form));
    // Gemeinsam genutzte bleiben immer — zu melden ist das nur, wenn es vorher anders hieß.
    left = [...failed, ...shared.filter((a) => promised.has(a.id))].map((a) => a.id);
  });
  if (!res.ok) return res;
  revalidatePath("/projekte", "layout");
  redirect(`${await notePath(noteId)}${leftAttachmentsQuery(left)}`);
}

/** Notiz als Checkliste führen bzw. wieder nicht (Rechte: setNoteChecklist über lib/access). */
export async function setNoteChecklistAction(noteId: string, checklist: boolean, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await setNoteChecklist(await requireActor(), noteId, checklist);
    return { message: checklist ? "Als Checkliste geführt." : "Wieder als Aufgaben geführt." };
  });
  // Zähler und Listen im Layout (Abschnittsleiste, Navigation) hängen daran.
  revalidatePath("/", "layout");
  return res;
}

export async function restoreNoteVersionAction(noteId: string, version: number, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await restoreNoteVersion(await requireActor(), noteId, version);
  });
  if (!res.ok) return res;
  revalidatePath("/projekte", "layout");
  redirect(await notePath(noteId));
}

// ---------------------------------------------------------------------------
// Dateien (Hochladen/Ersetzen laufen über /api/files — Datenstrom statt Formular)
// ---------------------------------------------------------------------------

export async function renameFileAction(fileId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await renameFile(await requireActor(), fileId, field(form, "name"));
    return { message: "Umbenannt." };
  });
  revalidatePath("/projekte", "layout");
  return res;
}

export async function moveFileAction(fileId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await moveFile(await requireActor(), fileId, { folder: field(form, "folder"), ...moveTargetOf(form) });
  });
  if (!res.ok) return res;
  revalidatePath("/projekte", "layout");
  redirect(await filePath(fileId));
}

export async function deleteFileAction(fileId: string, listPath: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await deleteFile(await requireActor(), fileId);
  });
  if (!res.ok) return res;
  revalidatePath("/projekte", "layout");
  redirect(safeReturn(listPath));
}

// ---------------------------------------------------------------------------
// Index
// ---------------------------------------------------------------------------

export async function reindexAction(sourceType: ChunkSourceType, sourceId: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await reindexSource(await requireActor(), sourceType, sourceId);
    return { message: "Indexierung eingestellt." };
  });
  revalidatePath("/projekte", "layout");
  return res;
}
