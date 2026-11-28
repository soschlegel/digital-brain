"use server";

import type { ChunkSourceType } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { field, runAction, type ActionState } from "@/lib/action";
import { requireActor } from "@/lib/auth/session";
import { deleteFile, moveFile, renameFile } from "@/lib/content/files";
import { fileHref, noteHref } from "@/lib/content/links";
import { createNote, deleteNote, moveNote, restoreNoteVersion, updateNote } from "@/lib/content/notes";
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
  return /^\/projekte\/[^/\\]/.test(path) ? path : "/projekte";
}

function optionalTopic(form: FormData, name = "topicId"): string | null {
  const v = field(form, name);
  return v ? v : null;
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

export async function updateNoteAction(noteId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const base = Number(field(form, "baseVersion"));
  const res = await runAction(async () => {
    await updateNote(await requireActor(), noteId, {
      title: field(form, "title"),
      content: field(form, "content"),
      baseVersion: Number.isInteger(base) && base > 0 ? base : undefined,
    });
  });
  if (!res.ok) return res;
  revalidatePath("/projekte", "layout");
  redirect(await notePath(noteId));
}

export async function deleteNoteAction(noteId: string, listPath: string, _s: ActionState): Promise<ActionState> {
  const res = await runAction(async () => {
    await deleteNote(await requireActor(), noteId);
  });
  if (!res.ok) return res;
  revalidatePath("/projekte", "layout");
  redirect(safeReturn(listPath));
}

export async function moveNoteAction(noteId: string, _s: ActionState, form: FormData): Promise<ActionState> {
  const res = await runAction(async () => {
    await moveNote(await requireActor(), noteId, { topicId: optionalTopic(form) });
  });
  if (!res.ok) return res;
  revalidatePath("/projekte", "layout");
  redirect(await notePath(noteId));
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
    await moveFile(await requireActor(), fileId, { folder: field(form, "folder"), topicId: optionalTopic(form) });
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
