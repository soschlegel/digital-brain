/**
 * Aufgaben-Index für den Bestand nachziehen: Notizen ohne Abgleichsstand
 * (vor dem Paket angelegt) oder mit älterem Stand. Idempotent — eine Notiz,
 * deren Stand zur Version passt, wird nicht angefasst. Läuft als Worker-Job
 * `tasks.backfill` beim Start und regelmäßig (lib/maintenance/periodic.ts),
 * nicht in der SQL-Migration.
 */
import { prisma } from "@/lib/prisma";

import { syncNoteTasks } from "./sync";

declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /** Aufgaben-Index für Notizen ohne/mit veraltetem Stand abgleichen. */
    "tasks.backfill": Record<string, never>;
  }
}

export const TASK_BACKFILL_JOB = "tasks.backfill";

export async function runTaskBackfill(opts: { batch?: number; maxNotes?: number; log?: (m: string) => void } = {}): Promise<{ notes: number; tasks: number }> {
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
  return { notes, tasks };
}
