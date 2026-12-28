/**
 * Aufgaben-Index für den Bestand nachziehen: Notizen ohne Abgleichsstand
 * (vor dem Paket angelegt) oder mit älterem Stand. Idempotent — eine Notiz,
 * deren Stand zur Version passt, wird nicht angefasst. Läuft als Worker-Job
 * `tasks.backfill` beim Start und regelmäßig (lib/maintenance/periodic.ts),
 * nicht in der SQL-Migration.
 */
import { listPlaceMembers } from "@/lib/access";
import { prisma } from "@/lib/prisma";

import { readTaskDates } from "./due";
import { isMemberName, resolveMentions } from "./parse";
import { dueFields, sameDueFields, syncNoteTasks } from "./sync";

declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /** Aufgaben-Index für Notizen ohne/mit veraltetem Stand abgleichen. */
    "tasks.backfill": Record<string, never>;
  }
}

export const TASK_BACKFILL_JOB = "tasks.backfill";

export async function runTaskBackfill(
  opts: { batch?: number; maxNotes?: number; log?: (m: string) => void } = {},
): Promise<{ notes: number; tasks: number; dueFixed: number }> {
  const batch = opts.batch ?? 100;
  const max = opts.maxNotes ?? 20_000;
  let notes = 0;
  let tasks = 0;
  const skipped = new Set<string>();
  while (notes < max) {
    const rows = await prisma.$queryRaw<Array<{ id: string }>>`
      SELECT n."id" FROM "Note" n
      LEFT JOIN "NoteTaskState" s ON s."noteId" = n."id"
      WHERE s."noteId" IS NULL OR s."version" <> n."version"
      ORDER BY n."createdAt"
      LIMIT ${batch + skipped.size}`;
    const todo = rows.filter((r) => !skipped.has(r.id));
    if (todo.length === 0) break;
    for (const { id } of todo) {
      try {
        const r = await prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT 1 FROM "Note" WHERE "id" = ${id} FOR UPDATE`;
          const note = await tx.note.findUnique({ where: { id } });
          return note ? syncNoteTasks(tx, note, { at: note.updatedAt }) : null;
        });
        if (r) tasks += r.created;
      } catch (err) {
        // Eine kaputte Notiz hält den Rest nicht auf; der nächste Lauf versucht es wieder.
        skipped.add(id);
        opts.log?.(`Notiz ${id}: ${String(err)}`);
      }
      notes++;
    }
  }
  const dueFixed = await recheckDueDates({ log: opts.log });
  return { notes, tasks, dueFixed };
}

/**
 * Fälligkeiten und Vorschläge im Index nach einer geänderten Regel nachziehen
 * (lib/tasks/due.ts, lib/dates): je Aufgabe mit erkanntem Datum dieselbe Zeile
 * mit demselben Bezug (`dueRef`) neu lesen und nur Abweichendes schreiben. So
 * werden auch die Fälligkeiten aus der Zeit vor `@Datum` umgestellt (Issue
 * #154): „bis Freitag“ ist danach ein Vorschlag für denselben Tag, die Aufgabe
 * nicht mehr fällig. Notiztext, Versionen und Kalender-Merker bleiben
 * unberührt. Rein und billig (nur Zeilen mit Datum), deshalb bei jedem Lauf;
 * ohne geänderte Regel ändert es nichts.
 */
export async function recheckDueDates(opts: { batch?: number; log?: (m: string) => void } = {}): Promise<number> {
  const batch = opts.batch ?? 500;
  let fixed = 0;
  let toSuggestion = 0;
  let cursor: string | undefined;
  // Ob `@Wort` eine Person ist, hängt vom Ort ab; je Ort einmal laden.
  const membersOf = new Map<string, Promise<Awaited<ReturnType<typeof listPlaceMembers>>>>();
  const members = (place: { projectId: string; topicId: string | null }) => {
    const key = `${place.projectId}/${place.topicId ?? ""}`;
    let found = membersOf.get(key);
    if (!found) membersOf.set(key, (found = listPlaceMembers(place)));
    return found;
  };
  for (;;) {
    const rows = await prisma.task.findMany({
      where: { dueRef: { not: null } },
      orderBy: { id: "asc" },
      take: batch,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      include: { note: { select: { projectId: true, topicId: true } } },
    });
    if (rows.length === 0) break;
    cursor = rows[rows.length - 1].id;
    for (const r of rows) {
      const people = r.text.includes("@") ? await members(r.note) : [];
      const dates = readTaskDates(r.text, { reference: r.dueRef!, isMember: (name) => isMemberName(name, people) });
      const next = dueFields(dates, r.dueRef, r);
      // Vor `@Datum` stand „@morgen“ auch als (unbekannter) Name im Index.
      const mentionsSame = r.mentions.join("\n") === dates.mentions.join("\n");
      if (sameDueFields(r, next) && mentionsSame) continue;
      // Nur, wenn sich die Zeile seit dem Lesen nicht geändert hat (sonst gleicht der nächste Abgleich ab).
      const res = await prisma.task.updateMany({
        where: { id: r.id, text: r.text, dueRef: r.dueRef, suggestDismissed: r.suggestDismissed },
        data: { ...next, ...(mentionsSame ? {} : { mentions: dates.mentions, assigneeIds: resolveMentions(dates.mentions, people) }) },
      });
      fixed += res.count;
      if (r.dueDate && next.suggestDate) toSuggestion += res.count;
    }
    if (rows.length < batch) break;
  }
  if (fixed) opts.log?.(`${fixed} Fälligkeit(en) nach der Erkennungsregel angepasst, davon ${toSuggestion} jetzt Vorschlag (Datum ohne @)`);
  return fixed;
}
