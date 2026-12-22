/**
 * Aufgaben-Index für den Bestand nachziehen: Notizen ohne Abgleichsstand
 * (vor dem Paket angelegt) oder mit älterem Stand. Idempotent — eine Notiz,
 * deren Stand zur Version passt, wird nicht angefasst. Läuft als Worker-Job
 * `tasks.backfill` beim Start und regelmäßig (lib/maintenance/periodic.ts),
 * nicht in der SQL-Migration.
 */
import { findFirstDate } from "@/lib/dates/parse";
import { prisma } from "@/lib/prisma";

import { syncNoteTasks } from "./sync";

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

function sameDue(row: { dueDate: Date | null; dueTime: string | null; dueText: string | null }, hit: ReturnType<typeof findFirstDate>): boolean {
  if (!hit) return row.dueDate === null;
  return row.dueDate?.toISOString().slice(0, 10) === hit.date && row.dueTime === (hit.startTime ?? null) && row.dueText === hit.text;
}

/**
 * Fälligkeiten im Index nach einer geänderten Erkennungsregel nachziehen
 * (lib/dates): je Aufgabe mit Fälligkeit dieselbe Zeile mit demselben Bezug
 * (`dueRef`) neu lesen. Weicht das Ergebnis ab — z. B. „geklärt (16.12.)“,
 * früher ein Jahr später, jetzt kürzlich vergangen —, wird nur die
 * Fälligkeit angepasst bzw. entfernt. Notiztext, Versionen und Kalender-
 * Merker (vom Nutzer bestätigte Termine) bleiben unberührt; die Fälligkeit
 * stammt ohnehin nur aus dem Text. Rein und billig (nur Zeilen mit Datum),
 * deshalb bei jedem Lauf; ohne geänderte Regel ändert es nichts.
 */
export async function recheckDueDates(opts: { batch?: number; log?: (m: string) => void } = {}): Promise<number> {
  const batch = opts.batch ?? 500;
  let fixed = 0;
  let cursor: string | undefined;
  for (;;) {
    const rows = await prisma.task.findMany({
      where: { dueRef: { not: null } },
      orderBy: { id: "asc" },
      take: batch,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      select: { id: true, text: true, dueDate: true, dueTime: true, dueText: true, dueRef: true },
    });
    if (rows.length === 0) break;
    cursor = rows[rows.length - 1].id;
    for (const r of rows) {
      const hit = findFirstDate(r.text, { reference: r.dueRef! });
      if (sameDue(r, hit)) continue;
      // Nur, wenn sich die Zeile seit dem Lesen nicht geändert hat (sonst gleicht der nächste Abgleich ab).
      const res = await prisma.task.updateMany({
        where: { id: r.id, text: r.text, dueRef: r.dueRef },
        data: hit
          ? { dueDate: new Date(`${hit.date}T00:00:00.000Z`), dueTime: hit.startTime ?? null, dueText: hit.text }
          : { dueDate: null, dueTime: null, dueText: null, dueRef: null },
      });
      fixed += res.count;
    }
    if (rows.length < batch) break;
  }
  if (fixed) opts.log?.(`${fixed} Fälligkeit(en) nach der Erkennungsregel angepasst`);
  return fixed;
}
