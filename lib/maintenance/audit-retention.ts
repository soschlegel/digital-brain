/**
 * Aufbewahrung des AuditLog (Issue #133): Der Aufräumlauf des Workers löscht
 * Einträge, die älter als `AUDIT_RETENTION_DAYS` Tage sind.
 *
 * Zwei Anzeigen lesen auch alte Einträge; solange das Repo besteht, bleiben
 * die nötigen Zeilen deshalb stehen:
 *   - `repo.commit`: „über API-Key „<Name>““ an einem Commit
 *     (repoCommitOrigins, lib/git/service.ts) — nur hier vermerkt, der
 *     Trailer im Commit ist fälschbar;
 *   - der jüngste `repo.push` je Repo: wer zuletzt gepusht hat
 *     („Zuletzt geändert“, lib/overview/service.ts).
 *
 * Gelöscht wird in Portionen, je Portion eine eigene kurze Transaktion:
 * keine lange Sperre, und ein Abbruch verliert nichts (der nächste Lauf
 * macht weiter). Die Auswahl läuft über den Index auf `createdAt`.
 */
import { z } from "zod";

import { NEW_WINDOW_DAYS } from "@/lib/navigation/service";
import { prisma } from "@/lib/prisma";

export const AUDIT_RETENTION_DEFAULT_DAYS = 365;
/** Darunter verlöre der Punkt „Neues“ Einträge aus seinem Fenster. */
export const AUDIT_RETENTION_MIN_DAYS = NEW_WINDOW_DAYS;
export const AUDIT_PURGE_BATCH = 1000;

const DAY_MS = 86_400_000;

const retentionDays = z
  .string()
  .trim()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.number().int().max(36_500));

/**
 * Frist in Tagen; 0 = nie löschen. Leer (der Stack reicht nicht Gesetztes
 * leer durch) = Standard. Ungültiges = Standard mit Warnung — ein
 * Tippfehler darf weder alles löschen noch das Löschen still abschalten.
 */
export function auditRetentionDays(
  value: string | undefined = process.env.AUDIT_RETENTION_DAYS,
  warn: (msg: string) => void = (m) => console.warn(`[audit] ${m}`),
): number {
  if ((value ?? "").trim() === "") return AUDIT_RETENTION_DEFAULT_DAYS;
  const parsed = retentionDays.safeParse(value);
  if (!parsed.success) {
    warn(`AUDIT_RETENTION_DAYS ist ungültig (ganze Zahl von 0 bis 36500 erwartet) — es gilt der Standard ${AUDIT_RETENTION_DEFAULT_DAYS}.`);
    return AUDIT_RETENTION_DEFAULT_DAYS;
  }
  if (parsed.data > 0 && parsed.data < AUDIT_RETENTION_MIN_DAYS) {
    warn(`AUDIT_RETENTION_DAYS=${parsed.data} ist zu kurz — es gelten mindestens ${AUDIT_RETENTION_MIN_DAYS} Tage.`);
    return AUDIT_RETENTION_MIN_DAYS;
  }
  return parsed.data;
}

export type AuditPurgeOptions = {
  now?: Date;
  /** Frist in Tagen (Standard: aus der Umgebung). */
  days?: number;
  batchSize?: number;
  /** Beenden des Workers: nach der laufenden Portion aufhören. */
  signal?: AbortSignal;
  log?: (msg: string) => void;
};

/** Löscht abgelaufene Einträge; ein Eintrag genau am Stichtag bleibt. */
export async function purgeAuditLog(opts: AuditPurgeOptions = {}): Promise<{ days: number; deleted: number; batches: number }> {
  const days = opts.days ?? auditRetentionDays(process.env.AUDIT_RETENTION_DAYS, opts.log);
  let deleted = 0;
  let batches = 0;
  if (days === 0) return { days, deleted, batches };
  const cutoff = new Date((opts.now ?? new Date()).getTime() - days * DAY_MS);
  const size = opts.batchSize ?? AUDIT_PURGE_BATCH;
  while (!opts.signal?.aborted) {
    const n = await prisma.$executeRaw`
      DELETE FROM "AuditLog" WHERE "id" IN (
        SELECT a."id" FROM "AuditLog" a
        WHERE a."createdAt" < ${cutoff}
          AND NOT (
            a."entityType" = 'Repo'
            AND a."action" IN ('repo.commit', 'repo.push')
            AND EXISTS (SELECT 1 FROM "Repo" r WHERE r."id" = a."entityId")
            AND (
              a."action" = 'repo.commit'
              OR NOT EXISTS (
                SELECT 1 FROM "AuditLog" b
                WHERE b."entityType" = 'Repo' AND b."entityId" = a."entityId" AND b."action" = 'repo.push'
                  AND (b."createdAt", b."id") > (a."createdAt", a."id")
              )
            )
          )
        ORDER BY a."createdAt"
        LIMIT ${size}
      )`;
    if (n > 0) batches++;
    deleted += n;
    if (n < size) break;
  }
  return { days, deleted, batches };
}
