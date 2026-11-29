import { fetchDedupeKey, runBookmarkFetchBackfill } from "@/lib/bookmarks/fetch";
import { runBookmarkFetch } from "@/lib/bookmarks/fetch-run";
import { prisma } from "@/lib/prisma";

import type { JobHandlerMap } from "../types";

/**
 * Links: Zielseiten abrufen (lib/bookmarks/fetch-run.ts) und den Bestand
 * einreihen. Beide Jobs lösen zuerst ihren dedupeKey, damit „Neu abrufen“
 * bzw. eine Adressänderung während des Laufs einen neuen Job einstellen
 * kann, statt im laufenden aufzugehen.
 */
export const bookmarkHandlers: JobHandlerMap = {
  "bookmark.fetch": async (payload, job, ctx) => {
    const key = fetchDedupeKey(payload.bookmarkId);
    await prisma.job.update({ where: { id: job.id }, data: { dedupeKey: null } }).catch(() => undefined);
    try {
      await runBookmarkFetch(payload.bookmarkId, job, { signal: ctx.signal, log: ctx.log });
    } catch (err) {
      // Vorübergehender Fehler: Kam inzwischen ein neuer Abruf-Job dazu,
      // übernimmt der — dieser endet. Sonst den Schlüssel zurücknehmen
      // (spätere Anfragen gehen im Wiederholungsversuch auf) und wiederholen.
      const newer = await prisma.job.count({ where: { dedupeKey: key, status: { in: ["PENDING", "RUNNING"] } } });
      if (newer > 0) return;
      await prisma.job.update({ where: { id: job.id }, data: { dedupeKey: key } }).catch(() => undefined);
      throw err;
    }
  },
  "bookmark.fetch.backfill": async (_payload, job, ctx) => {
    await prisma.job.update({ where: { id: job.id }, data: { dedupeKey: null } }).catch(() => undefined);
    const n = await runBookmarkFetchBackfill();
    if (n) ctx.log(`${n} Links zum Abruf eingereiht`);
  },
};
