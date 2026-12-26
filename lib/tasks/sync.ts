/**
 * Abgleich des Aufgaben-Index einer Notiz mit ihrem Markdown — aufgerufen in
 * der Transaktion von createNote/saveNote/moveNote (lib/content/notes.ts) und
 * vom Worker für den Bestand (lib/tasks/backfill.ts).
 *
 * Fälligkeit: erste Zeitangabe der Zeile (lib/dates), relativ zum
 * Bezugszeitpunkt der Zeile. Der Bezug bleibt, solange die erkannte
 * Textstelle gleich bleibt („Milch morgen“ → „Milch kaufen morgen“ verschiebt
 * nichts); eine neue Textstelle bekommt den Zeitpunkt dieser Speicherung.
 * Ohne bisherigen Index (Bestand) gilt die älteste Version, seit der die
 * Zeile unverändert vorkommt.
 */
import type { Prisma } from "@/lib/generated/prisma/client";

import { listPlaceMembers } from "@/lib/access";
import { findFirstDate } from "@/lib/dates/parse";
import type { Db } from "@/lib/prisma";

import { lineOrigin, parseTasks, reconcileTasks, resolveMentions, versionLines } from "./parse";

type NoteLike = { id: string; projectId: string; topicId: string | null; content: string; version: number; updatedAt?: Date };

/** Versionen, die für die Herkunft einer Zeile höchstens durchsucht werden. */
const ORIGIN_VERSIONS = 200;

function dateOnly(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

export async function syncNoteTasks(db: Db, note: NoteLike, opts: { at?: Date } = {}): Promise<{ created: number; updated: number; deleted: number }> {
  const at = opts.at ?? new Date();
  const parsed = parseTasks(note.content);
  const [previous, state] = await Promise.all([
    db.task.findMany({ where: { noteId: note.id } }),
    db.noteTaskState.findUnique({ where: { noteId: note.id }, select: { version: true } }),
  ]);
  const ids = reconcileTasks(previous, parsed);
  const prevById = new Map(previous.map((p) => [p.id, p]));
  const members = parsed.some((p) => p.mentions.length > 0) ? await listPlaceMembers({ projectId: note.projectId, topicId: note.topicId }, db) : [];

  // Bestand ohne Index: Herkunft der Zeilen aus den Versionen.
  let origins: Array<{ createdAt: Date; lines: Set<string> }> | null = null;
  if (!state && previous.length === 0 && parsed.length > 0) {
    const versions = await db.noteVersion.findMany({
      where: { noteId: note.id },
      orderBy: { version: "desc" },
      take: ORIGIN_VERSIONS,
      select: { createdAt: true, content: true },
    });
    origins = versions.map((v) => ({ createdAt: v.createdAt, lines: versionLines(v.content) }));
  }
  const contentLines = note.content.split("\n");

  let created = 0;
  let updated = 0;
  const keep = new Set<string>();
  for (const [i, p] of parsed.entries()) {
    const prev = ids[i] ? prevById.get(ids[i]!) : undefined;
    // Fälligkeit: alter Bezug, wenn dieselbe Textstelle erkannt wird.
    let ref = prev?.dueRef ?? null;
    let hit = ref ? findFirstDate(p.text, { reference: ref }) : null;
    if (!hit || hit.text !== prev?.dueText) {
      ref = origins ? lineOrigin(origins, contentLines[p.line] ?? "", at) : at;
      hit = findFirstDate(p.text, { reference: ref });
    }
    const data = {
      position: p.position,
      line: p.line,
      text: p.text,
      normText: p.normText,
      done: p.done,
      dueDate: hit ? dateOnly(hit.date) : null,
      dueTime: hit?.startTime ?? null,
      dueText: hit?.text ?? null,
      dueRef: hit ? ref : null,
      mentions: p.mentions,
      assigneeIds: resolveMentions(p.mentions, members),
    } satisfies Prisma.TaskUncheckedUpdateInput;
    if (prev) {
      keep.add(prev.id);
      const same =
        prev.position === data.position &&
        prev.line === data.line &&
        prev.text === data.text &&
        prev.done === data.done &&
        (prev.dueDate?.getTime() ?? null) === (data.dueDate?.getTime() ?? null) &&
        prev.dueTime === data.dueTime &&
        prev.dueText === data.dueText &&
        prev.mentions.join("\n") === data.mentions.join("\n") &&
        prev.assigneeIds.join("\n") === data.assigneeIds.join("\n");
      if (!same) {
        await db.task.update({ where: { id: prev.id }, data });
        // Die Anmerkung (lib/tasks/remarks.ts) merkt sich den Wortlaut, falls die Zeile später verschwindet.
        if (prev.text !== data.text) await db.taskRemark.updateMany({ where: { taskId: prev.id }, data: { taskText: data.text } });
        updated++;
      }
    } else {
      await db.task.create({ data: { ...data, noteId: note.id } });
      created++;
    }
  }
  const gone = previous.filter((p) => !keep.has(p.id)).map((p) => p.id);
  // Anmerkungen gehen nicht mit: Der Fremdschlüssel setzt `taskId` auf null, sie bleiben verwaist an der Notiz.
  if (gone.length) await db.task.deleteMany({ where: { id: { in: gone } } });
  await db.noteTaskState.upsert({
    where: { noteId: note.id },
    create: { noteId: note.id, version: note.version },
    update: { version: note.version },
  });
  return { created, updated, deleted: gone.length };
}
