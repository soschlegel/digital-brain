/**
 * Aufträge eines hart beendeten Workers sofort wieder einreihen (Issue #189).
 *
 * Endet der Prozess ohne Vorwarnung (Stromausfall, Speichermangel,
 * `docker kill`), bleiben seine Jobs RUNNING. Allgemein gelten sie erst nach
 * 30 Minuten als verwaist (`recoverStaleJobs`): Nicht jeder Handler gibt
 * Lebenszeichen, und einem fremden Worker ist nicht anzusehen, ob er noch
 * arbeitet. Am eigenen Rechner schon: `lockedBy` nennt Rechner und Prozess.
 * Der Rechnername eines Containers ist seine Kennung und bleibt beim Neustart
 * gleich; ein neuer Container heißt anders, dessen Vorgänger betrifft das nicht.
 */
import { hostname } from "node:os";

import { prisma } from "@/lib/prisma";

import { nextStateAfterFailure } from "./backoff";

/** Kennung dieses Worker-Prozesses in `Job.lockedBy`. */
export function workerId(): string {
  return `${hostname()}:${process.pid}`;
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM: Den Prozess gibt es, er gehört nur jemand anderem.
    return (err as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

/**
 * Nur beim Start aufrufen, BEVOR dieser Prozess Jobs holt: Dann stammt auch
 * eine Sperre mit der eigenen Prozessnummer von einem Vorgänger (im Container
 * hat der Worker nach jedem Neustart meist dieselbe). Liefert die Anzahl.
 *
 * Aufträge ohne verbleibenden Versuch bleiben der 30-Minuten-Frist überlassen.
 * Sonst risse ein Auftrag, der den Worker selbst abstürzen lässt, ihn nach
 * jedem Neustart gleich wieder mit.
 */
export async function requeueOwnOrphans(now = new Date()): Promise<number> {
  const prefix = `${hostname()}:`;
  const jobs = await prisma.job.findMany({
    where: { status: "RUNNING", lockedBy: { startsWith: prefix } },
    select: { id: true, attempts: true, maxAttempts: true, lockedBy: true, lockedAt: true },
  });
  let requeued = 0;
  for (const job of jobs) {
    const pid = Number(job.lockedBy!.slice(prefix.length));
    if (!Number.isInteger(pid) || pid <= 0 || (pid !== process.pid && isProcessAlive(pid))) continue;
    const next = nextStateAfterFailure(job, now);
    if (next.status === "FAILED") continue;
    const res = await prisma.job.updateMany({
      // Nur, wenn ihn inzwischen niemand anders übernommen hat.
      where: { id: job.id, status: "RUNNING", lockedBy: job.lockedBy, lockedAt: job.lockedAt },
      data: { status: "PENDING", runAt: next.runAt, lockedAt: null, lockedBy: null },
    });
    requeued += res.count;
  }
  return requeued;
}
