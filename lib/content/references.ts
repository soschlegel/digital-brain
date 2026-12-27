/**
 * Verweise aus Notizen (Tabelle NoteReference) — „Verwendet in“, Auflösen
 * für MCP, Nachziehen des Bestands. Beschreibung:
 * docs/komponenten/verweise.md.
 *
 * - Beim Anlegen/Speichern einer Notiz ermittelt der reine Parser
 *   (reference-parse.ts) die internen Verweise des aktuellen Markdown und
 *   ersetzt die Zeilen der Notiz in DERSELBEN Transaktion
 *   (syncNoteReferences). Automatisch gespeicherte Stände zählen wie feste.
 * - Rechte: Rückverweise nennen nur Notizen, die der Akteur lesen darf
 *   (readableWhere aus lib/access). Ob er das ZIEL sehen darf, prüft der
 *   Aufrufer vorher (Detailseite, MCP-Werkzeug laden das Ziel über ihren
 *   Dienst). Aufgelöste Verweise (resolveReferences) nennen Titel nur für
 *   lesbare Ziele — Unsichtbares und Gelöschtes bleiben ohne Titel.
 * - Anmerkungen zu Aufgaben (lib/tasks/remarks.ts) haben ihre eigene Tabelle
 *   (TaskRemarkReference, syncRemarkReferences) und erscheinen am Ziel als
 *   Aufgabe (listReferencingRemarks); Leserecht wie bei der Notiz.
 * - Bestand: Job `content.note-references.backfill` (Worker beim Start,
 *   gesteuert über InstanceSetting `noteReferences.parserVersion`),
 *   idempotent, in Stapeln.
 */
import type { NoteReferenceTarget } from "@/lib/generated/prisma/client";
import { z } from "zod";

import { readableWhere, type Actor } from "@/lib/access";
import { enqueue } from "@/lib/jobs/queue";
import { prisma, type Db } from "@/lib/prisma";

import { ORPHAN_REMARKS_ANCHOR, taskDetailHref } from "@/lib/tasks/links";

import { bookmarkHref, diagramHref, fileHref, noteHref, type ContentPlace } from "./links";
import { extractReferences, REFERENCE_LABEL, type ContentReference, type ReferenceType } from "./reference-parse";

declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /** Verweise aller Notizen (neu) ermitteln — einmalig nach Einführung bzw. Parser-Änderung. */
    "content.note-references.backfill": { parserVersion: number };
  }
}

export const BACKFILL_JOB = "content.note-references.backfill";
/**
 * Erhöhen, wenn der Parser anders erkennt oder eine Herkunft dazukommt — der
 * Worker zieht den Bestand dann neu nach. 2: Verweise aus Anmerkungen.
 */
export const REFERENCE_PARSER_VERSION = 2;
export const PARSER_VERSION_KEY = "noteReferences.parserVersion";

const id = z.string().min(1).max(100);
const targetType = z.enum(["NOTE", "FILE", "BOOKMARK", "DIAGRAM"]);

/** Herkünfte, deren absolute Adressen als intern gelten (öffentliche Adresse der App). */
export function referenceOrigins(env: Record<string, string | undefined> = process.env): string[] {
  const out: string[] = [];
  for (const v of [env.AUTH_URL, env.PUBLIC_URL]) {
    try {
      if (v) out.push(new URL(v).origin);
    } catch {
      // ungültige Angabe: einfach nicht berücksichtigen
    }
  }
  return out;
}

/** Verweise eines Markdown-Texts ohne Selbstverweis. */
export function referencesOf(noteId: string, content: string): ContentReference[] {
  return extractReferences(content, { origins: referenceOrigins() }).filter((r) => !(r.type === "NOTE" && r.id === noteId));
}

/** Ersetzt die Verweise der Notiz (in der Transaktion des Speicherns). */
export async function syncNoteReferences(db: Db, noteId: string, content: string): Promise<number> {
  const refs = referencesOf(noteId, content);
  await db.noteReference.deleteMany({ where: { noteId } });
  if (refs.length > 0) {
    await db.noteReference.createMany({
      data: refs.map((r) => ({ noteId, targetType: r.type as NoteReferenceTarget, targetId: r.id })),
      skipDuplicates: true,
    });
  }
  return refs.length;
}

/** Ersetzt die Verweise einer Anmerkung (in der Transaktion des Speicherns); auf die eigene Notiz zählt nicht. */
export async function syncRemarkReferences(db: Db, remark: { id: string; noteId: string; content: string }): Promise<number> {
  const refs = referencesOf(remark.noteId, remark.content);
  await db.taskRemarkReference.deleteMany({ where: { remarkId: remark.id } });
  if (refs.length > 0) {
    await db.taskRemarkReference.createMany({
      data: refs.map((r) => ({ remarkId: remark.id, targetType: r.type as NoteReferenceTarget, targetId: r.id })),
      skipDuplicates: true,
    });
  }
  return refs.length;
}

function placeOf(p: { project: { slug: string }; topic: { slug: string } | null }): ContentPlace {
  return { projectSlug: p.project.slug, topicSlug: p.topic?.slug ?? null };
}

function placeLabel(p: { project: { name: string }; topic: { name: string } | null }): string {
  return p.topic ? `${p.project.name} · ${p.topic.name}` : p.project.name;
}

export type ReferencingNote = { id: string; title: string; href: string; place: string; projectId: string; topicId: string | null; updatedAt: Date };

/**
 * Notizen, die auf das Ziel verweisen — nur lesbare (lib/access). Das Recht
 * am Ziel selbst prüft der Aufrufer. Zuletzt geänderte zuerst.
 */
export async function listReferencingNotes(actor: Actor, target: ContentReference, opts: { limit?: number } = {}): Promise<ReferencingNote[]> {
  const t = { type: targetType.parse(target.type), id: id.parse(target.id) };
  const readable = await readableWhere(actor);
  const rows = await prisma.note.findMany({
    where: { AND: [readable, { references: { some: { targetType: t.type, targetId: t.id } } }, ...(t.type === "NOTE" ? [{ id: { not: t.id } }] : [])] },
    orderBy: { updatedAt: "desc" },
    take: Math.min(Math.max(opts.limit ?? 50, 1), 200),
    select: { id: true, title: true, projectId: true, topicId: true, updatedAt: true, project: { select: { slug: true, name: true } }, topic: { select: { slug: true, name: true } } },
  });
  return rows.map((n) => ({
    id: n.id,
    title: n.title,
    href: noteHref(placeOf(n), n.id),
    place: placeLabel(n),
    projectId: n.projectId,
    topicId: n.topicId,
    updatedAt: n.updatedAt,
  }));
}

export type ReferencingRemark = {
  id: string;
  /** null = verwaist (die Aufgabenzeile gibt es nicht mehr). */
  taskId: string | null;
  taskText: string;
  /** Detailansicht der Aufgabe, bei verwaisten der Abschnitt in der Notiz. */
  href: string;
  noteId: string;
  noteTitle: string;
  noteHref: string;
  place: string;
};

/**
 * Anmerkungen zu Aufgaben, die auf das Ziel verweisen — nur aus lesbaren
 * Notizen (lib/access). Das Recht am Ziel prüft der Aufrufer. Zuletzt
 * geänderte zuerst.
 */
export async function listReferencingRemarks(actor: Actor, target: ContentReference, opts: { limit?: number } = {}): Promise<ReferencingRemark[]> {
  const t = { type: targetType.parse(target.type), id: id.parse(target.id) };
  const rows = await prisma.taskRemark.findMany({
    where: { note: await readableWhere(actor), references: { some: { targetType: t.type, targetId: t.id } } },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    take: Math.min(Math.max(opts.limit ?? 50, 1), 200),
    select: {
      id: true,
      taskId: true,
      taskText: true,
      note: { select: { id: true, title: true, project: { select: { slug: true, name: true } }, topic: { select: { slug: true, name: true } } } },
    },
  });
  return rows.map((r) => {
    const note = noteHref(placeOf(r.note), r.note.id);
    return {
      id: r.id,
      taskId: r.taskId,
      taskText: r.taskText,
      href: r.taskId ? taskDetailHref(r.taskId) : `${note}#${ORPHAN_REMARKS_ANCHOR}`,
      noteId: r.note.id,
      noteTitle: r.note.title,
      noteHref: note,
      place: placeLabel(r.note),
    };
  });
}

export type ResolvedReference = ContentReference & {
  /** Für den Akteur sichtbar und vorhanden. */
  accessible: boolean;
  label: string;
  title?: string;
  /** Adresse der Detailseite (nur wenn sichtbar). */
  href?: string;
};

const PLACE_SELECT = { projectId: true, topicId: true, project: { select: { slug: true, name: true } }, topic: { select: { slug: true, name: true } } } as const;

/**
 * Verweise auflösen: Titel und Adresse nur für Ziele, die der Akteur lesen
 * darf; sonst nur Art und Id (nicht sichtbar oder gelöscht — bewusst nicht
 * unterscheidbar).
 */
export async function resolveReferences(actor: Actor, refs: ContentReference[]): Promise<ResolvedReference[]> {
  if (refs.length === 0) return [];
  const readable = await readableWhere(actor);
  const ids = (type: ReferenceType) => refs.filter((r) => r.type === type).map((r) => r.id);
  const [notes, files, bookmarks, diagrams] = await Promise.all([
    ids("NOTE").length ? prisma.note.findMany({ where: { AND: [readable, { id: { in: ids("NOTE") } }] }, select: { id: true, title: true, ...PLACE_SELECT } }) : [],
    ids("FILE").length ? prisma.fileEntry.findMany({ where: { AND: [readable, { id: { in: ids("FILE") } }] }, select: { id: true, name: true, ...PLACE_SELECT } }) : [],
    ids("BOOKMARK").length
      ? prisma.bookmark.findMany({ where: { AND: [readable, { id: { in: ids("BOOKMARK") } }] }, select: { id: true, title: true, ...PLACE_SELECT } })
      : [],
    ids("DIAGRAM").length
      ? prisma.diagram.findMany({ where: { AND: [readable, { id: { in: ids("DIAGRAM") } }] }, select: { id: true, title: true, ...PLACE_SELECT } })
      : [],
  ]);
  const found = new Map<string, { title: string; href: string }>();
  for (const n of notes) found.set(`NOTE:${n.id}`, { title: n.title, href: noteHref(placeOf(n), n.id) });
  for (const f of files) found.set(`FILE:${f.id}`, { title: f.name, href: fileHref(placeOf(f), f.id) });
  for (const b of bookmarks) found.set(`BOOKMARK:${b.id}`, { title: b.title, href: bookmarkHref(placeOf(b), b.id) });
  for (const d of diagrams) found.set(`DIAGRAM:${d.id}`, { title: d.title, href: diagramHref(placeOf(d), d.id) });
  return refs.map((r) => {
    const f = found.get(`${r.type}:${r.id}`);
    return f ? { ...r, accessible: true, label: REFERENCE_LABEL[r.type], title: f.title, href: f.href } : { ...r, accessible: false, label: REFERENCE_LABEL[r.type] };
  });
}

/**
 * Wohin ein stabiler Verweis (/verweis/<art>/<id>) gerade führt — nur, wenn
 * der Akteur das Ziel lesen darf; sonst null (→ 404 der App).
 */
export async function referenceTarget(actor: Actor, ref: ContentReference): Promise<string | null> {
  const [r] = await resolveReferences(actor, [{ type: targetType.parse(ref.type), id: id.parse(ref.id) }]);
  return r?.accessible && r.href ? r.href : null;
}

// ── Bestand nachziehen ───────────────────────────────────────────────────

/**
 * Ermittelt die Verweise ALLER Notizen samt ihren Anmerkungen neu (in Stapeln nach Id). Idempotent:
 * mehrfach laufen ergibt denselben Stand. Gleichzeitiges Speichern ist
 * unkritisch — jede Notiz wird in einer eigenen Transaktion unter Zeilensperre
 * aus ihrem aktuellen Inhalt berechnet.
 */
export async function backfillNoteReferences(opts: { batch?: number; log?: (m: string) => void; projectId?: string } = {}): Promise<{ notes: number; references: number }> {
  const batch = opts.batch ?? 200;
  let cursor: string | undefined;
  let notes = 0;
  let references = 0;
  for (;;) {
    const ids = await prisma.note.findMany({
      // `projectId`: Teil-Lauf über ein Projekt (Tests; der Job läuft über alles).
      ...(opts.projectId ? { where: { projectId: opts.projectId } } : {}),
      select: { id: true },
      orderBy: { id: "asc" },
      take: batch,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (ids.length === 0) break;
    for (const { id: noteId } of ids) {
      references += await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT 1 FROM "Note" WHERE "id" = ${noteId} FOR UPDATE`;
        const n = await tx.note.findUnique({ where: { id: noteId }, select: { content: true, taskRemarks: { select: { id: true, noteId: true, content: true } } } });
        if (!n) return 0;
        let count = await syncNoteReferences(tx, noteId, n.content);
        // Anmerkungen werden unter derselben Sperre gespeichert (lib/tasks/remarks.ts).
        for (const r of n.taskRemarks) count += await syncRemarkReferences(tx, r);
        return count;
      });
      notes++;
    }
    cursor = ids[ids.length - 1].id;
    opts.log?.(`${notes} Notizen verarbeitet`);
  }
  return { notes, references };
}

/** Läuft der Bestand schon mit dem aktuellen Parser? */
export async function referencesUpToDate(): Promise<boolean> {
  const row = await prisma.instanceSetting.findUnique({ where: { key: PARSER_VERSION_KEY } });
  return row?.value === REFERENCE_PARSER_VERSION;
}

export async function markReferencesUpToDate(version = REFERENCE_PARSER_VERSION): Promise<void> {
  await prisma.instanceSetting.upsert({ where: { key: PARSER_VERSION_KEY }, create: { key: PARSER_VERSION_KEY, value: version }, update: { value: version } });
}

/** Beim Start des Workers: Job einstellen, falls der Bestand (noch) nicht passt. */
export async function ensureReferenceBackfill(): Promise<boolean> {
  if (await referencesUpToDate()) return false;
  const res = await enqueue(BACKFILL_JOB, { parserVersion: REFERENCE_PARSER_VERSION }, { dedupeKey: `${BACKFILL_JOB}:${REFERENCE_PARSER_VERSION}`, maxAttempts: 5 });
  return !res.deduplicated;
}

/** Verweise auf Ziele, die es nicht mehr gibt (maintenance.cleanup). */
export async function removeOrphanReferences(olderThan: Date): Promise<number> {
  // Tabellennamen aus der festen Liste, nie aus Eingaben.
  const tables: Record<NoteReferenceTarget, string> = { NOTE: "Note", FILE: "FileEntry", BOOKMARK: "Bookmark", DIAGRAM: "Diagram" };
  let removed = 0;
  for (const from of ["NoteReference", "TaskRemarkReference"]) {
    for (const [type, table] of Object.entries(tables) as Array<[NoteReferenceTarget, string]>) {
      removed += await prisma.$executeRawUnsafe(
        `DELETE FROM "${from}" r WHERE r."targetType" = $1::"NoteReferenceTarget" AND r."createdAt" < $2
           AND NOT EXISTS (SELECT 1 FROM "${table}" x WHERE x."id" = r."targetId")`,
        type,
        olderThan,
      );
    }
  }
  return removed;
}
