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

import { listPlaceMembers, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { findFirstDate } from "@/lib/dates/parse";
import type { Db } from "@/lib/prisma";

import { publishTaskLinked } from "./events";
import { lineOrigin, normalizeTaskText, parseTasks, reconcileTasks, resolveMentions, versionLines } from "./parse";

type NoteLike = { id: string; projectId: string; topicId: string | null; content: string; version: number; updatedAt?: Date };

/** Versionen, die für die Herkunft einer Zeile höchstens durchsucht werden. */
const ORIGIN_VERSIONS = 200;

function dateOnly(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

/**
 * Hängt verwaiste Anmerkungen wieder an, wenn ihre Zeile zurückkommt
 * (ausgeschnitten, automatisch gespeichert, wieder eingefügt): nur an eben
 * angelegte Aufgaben — die haben noch keine — und nur bei genau gleichem
 * Wortlaut (normalisiert wie im Abgleich). Bei mehreren gleichen die älteste
 * Anmerkung an die erste Aufgabe.
 */
async function reattachRemarks(db: Db, note: NoteLike, fresh: ReadonlyArray<{ id: string; text: string; normText: string }>, actor: Actor | null): Promise<void> {
  if (fresh.length === 0) return;
  const orphans = await db.taskRemark.findMany({
    where: { noteId: note.id, taskId: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, taskText: true },
  });
  for (const task of fresh) {
    const i = orphans.findIndex((o) => normalizeTaskText(o.taskText) === task.normText);
    if (i < 0) continue;
    const [remark] = orphans.splice(i, 1);
    await db.taskRemark.update({ where: { id: remark.id }, data: { taskId: task.id, taskText: task.text } });
    await audit(
      {
        actor,
        action: "task.remark_assign",
        entityType: "TaskRemark",
        entityId: remark.id,
        projectId: note.projectId,
        topicId: note.topicId,
        details: { noteId: note.id, text: task.text, taskId: task.id, automatic: true },
      },
      db,
    );
  }
}

/**
 * Hängt die verwaisten Verknüpfungen (lib/tasks/place-links.ts) mit diesem
 * Wortlaut an eine Aufgabe derselben Notiz. Hat sie das Ziel schon, fällt die
 * verwaiste weg — je Aufgabe und Ziel gibt es nur eine. Wie viele es waren.
 * `formerTaskId` grenzt auf die einer verschwundenen Zeile ein (null = von
 * früher, Zeile unbekannt); ohne Angabe alle mit dem Wortlaut.
 */
export async function attachOrphanPlaceLinks(
  db: Db,
  note: { id: string; projectId: string; topicId: string | null },
  orphanText: string,
  task: { id: string; text: string },
  opts: { actor: Actor | null; automatic: boolean; formerTaskId?: string | null },
): Promise<number> {
  const norm = normalizeTaskText(orphanText);
  const links = await db.taskPlaceLink.findMany({
    where: { noteId: note.id, OR: [{ taskId: null }, { taskId: task.id }] },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, taskId: true, taskText: true, formerTaskId: true, projectId: true, topicId: true },
  });
  const target = (l: { projectId: string; topicId: string | null }) => `${l.projectId}/${l.topicId ?? ""}`;
  const taken = new Set(links.filter((l) => l.taskId !== null).map(target));
  const orphans = links.filter((l) => l.taskId === null && normalizeTaskText(l.taskText) === norm && (opts.formerTaskId === undefined || l.formerTaskId === opts.formerTaskId));
  const attached: typeof orphans = [];
  for (const link of orphans) {
    if (taken.has(target(link))) {
      await db.taskPlaceLink.delete({ where: { id: link.id } });
      continue;
    }
    taken.add(target(link));
    attached.push(link);
    await db.taskPlaceLink.update({ where: { id: link.id }, data: { taskId: task.id, taskText: task.text, formerTaskId: null } });
    await audit(
      {
        actor: opts.actor,
        action: "task.link_assign",
        entityType: "TaskPlaceLink",
        entityId: link.id,
        projectId: note.projectId,
        topicId: note.topicId,
        details: { noteId: note.id, text: task.text, taskId: task.id, automatic: opts.automatic },
      },
      db,
    );
  }
  await publishTaskLinked(db, note, attached);
  return orphans.length;
}

/**
 * Wie `reattachRemarks`, für Verknüpfungen: Was an derselben Zeile hing, bleibt
 * zusammen. Bei mehreren gleichen Zeilen bekommt die erste Aufgabe die
 * Verknüpfungen, die am längsten bestehen, die nächste die folgenden.
 */
async function reattachPlaceLinks(db: Db, note: NoteLike, fresh: ReadonlyArray<{ id: string; text: string; normText: string }>, actor: Actor | null): Promise<void> {
  if (fresh.length === 0) return;
  const orphans = await db.taskPlaceLink.findMany({ where: { noteId: note.id, taskId: null }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { taskText: true, formerTaskId: true } });
  const waiting = [...new Map(orphans.map((o) => [JSON.stringify([o.formerTaskId, normalizeTaskText(o.taskText)]), o])).values()];
  for (const task of fresh) {
    const i = waiting.findIndex((o) => normalizeTaskText(o.taskText) === task.normText);
    if (i < 0) continue;
    const [group] = waiting.splice(i, 1);
    await attachOrphanPlaceLinks(db, note, task.text, task, { actor, automatic: true, formerTaskId: group.formerTaskId });
  }
}

/** `actor`: wer die Notiz speichert (nur fürs AuditLog); fehlt = System (Nachziehen des Bestands). */
export async function syncNoteTasks(db: Db, note: NoteLike, opts: { at?: Date; actor?: Actor } = {}): Promise<{ created: number; updated: number; deleted: number }> {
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

  const fresh: Array<{ id: string; text: string; normText: string }> = [];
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
        // Anmerkung (remarks.ts) und Verknüpfungen (place-links.ts) merken sich den Wortlaut, falls die Zeile später verschwindet.
        if (prev.text !== data.text) {
          await db.taskRemark.updateMany({ where: { taskId: prev.id }, data: { taskText: data.text } });
          await db.taskPlaceLink.updateMany({ where: { taskId: prev.id }, data: { taskText: data.text } });
        }
        updated++;
      }
    } else {
      fresh.push(await db.task.create({ data: { ...data, noteId: note.id }, select: { id: true, text: true, normText: true } }));
    }
  }
  const gone = previous.filter((p) => !keep.has(p.id)).map((p) => p.id);
  // Anmerkungen und Verknüpfungen gehen nicht mit: Der Fremdschlüssel setzt `taskId` auf null, sie bleiben verwaist an der Notiz.
  if (gone.length) {
    // Vorher merken, welche zusammengehörten: Danach unterscheidet gleichlautende Zeilen nichts mehr.
    const orphaned = await db.$queryRaw<Array<{ projectId: string; topicId: string | null }>>`
      UPDATE "TaskPlaceLink" SET "formerTaskId" = "taskId" WHERE "taskId" = ANY(${gone}) RETURNING "projectId", "topicId"`;
    await db.task.deleteMany({ where: { id: { in: gone } } });
    await publishTaskLinked(db, note, orphaned);
  }
  await reattachRemarks(db, note, fresh, opts.actor ?? null);
  await reattachPlaceLinks(db, note, fresh, opts.actor ?? null);
  await db.noteTaskState.upsert({
    where: { noteId: note.id },
    create: { noteId: note.id, version: note.version },
    update: { version: note.version },
  });
  return { created: fresh.length, updated, deleted: gone.length };
}
