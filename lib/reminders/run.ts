/**
 * Ein Lauf der Erinnerungen (Worker-Job `reminders.run`, alle 5 Minuten aus
 * lib/maintenance/periodic.ts).
 *
 * Je Person mit mindestens einem Push-Abo (nie gesperrte):
 *  1. Aufgaben laden, die sie JETZT lesen darf (Rechte zum Zeitpunkt des
 *     Sendens, nicht beim Anlegen — verschoben in einen Ort ohne Leserecht =
 *     keine Erinnerung),
 *  2. planen (rein, lib/reminders/plan.ts),
 *  3. die Schlüssel in ReminderSent vermerken — VOR dem Senden, in einer
 *     Transaktion; stößt sie auf einen schon vorhandenen Schlüssel (paralleler
 *     Lauf), sendet dieser Lauf für die Person nichts,
 *  4. EINE Mitteilung an alle Geräte. Kam sie wegen eines vorübergehenden
 *     Fehlers nirgends an, werden die Vermerke zurückgenommen (nächster Lauf
 *     versucht es wieder).
 *  5. Danach, eigenständig: fällige Wiedervorlagen „auch als Mitteilung“
 *     (lib/resurface/notify.ts) — gleiche Regeln, eigene Mitteilung.
 */
import type { Actor } from "@/lib/access";
import { prisma } from "@/lib/prisma";
import { deliverToUser } from "@/lib/push/subscriptions";
import { runResurfaceForUser } from "@/lib/resurface/notify";

import { composeMessage, planReminders } from "./plan";
import { getReminderPrefs } from "./settings";
import { loadReminderTasks } from "./tasks";

declare module "@/lib/jobs/types" {
  interface JobPayloads {
    /** Fällige Erinnerungen senden (regelmäßig). */
    "reminders.run": Record<string, never>;
  }
}

export const REMINDERS_JOB = "reminders.run";
/** Vermerke so lange aufheben (überfällige Aufgaben sollen nicht nach Monaten erneut kommen). */
export const SENT_RETENTION_MS = 400 * 24 * 3600_000;

export type RunStats = { users: number; notified: number; quiet: number; failed: number; resurfaced: number };

export async function runReminders(opts: { now?: Date; log?: (m: string) => void } = {}): Promise<RunStats> {
  const now = opts.now ?? new Date();
  const log = opts.log ?? (() => undefined);
  const users = await prisma.user.findMany({
    where: { status: { not: "BLOCKED" }, pushSubscriptions: { some: {} } },
    select: { id: true, role: true },
  });
  const stats: RunStats = { users: users.length, notified: 0, quiet: 0, failed: 0, resurfaced: 0 };
  for (const u of users) {
    const actor: Actor = { kind: "session", userId: u.id, userRole: u.role };
    try {
      const r = await runForUser(actor, now);
      if (r === "quiet") stats.quiet++;
      else if (r === "sent") stats.notified++;
      else if (r === "failed") stats.failed++;
    } catch (err) {
      stats.failed++;
      log(`Erinnerungen für einen Nutzer fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`);
    }
    // Wiedervorlagen getrennt: Ein Fehler bei den Aufgaben hält sie nicht auf (und umgekehrt).
    try {
      const r = await runResurfaceForUser(actor, await getReminderPrefs(u.id), now);
      if (r === "sent") stats.resurfaced++;
      else if (r === "failed") stats.failed++;
    } catch (err) {
      stats.failed++;
      log(`Wiedervorlagen für einen Nutzer fehlgeschlagen: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  await prisma.reminderSent.deleteMany({ where: { sentAt: { lt: new Date(now.getTime() - SENT_RETENTION_MS) } } });
  return stats;
}

export async function runForUser(actor: Actor, now: Date): Promise<"quiet" | "nothing" | "sent" | "failed" | "busy"> {
  const prefs = await getReminderPrefs(actor.userId);
  const [tasks, sentRows] = await Promise.all([
    loadReminderTasks(actor, now),
    prisma.reminderSent.findMany({ where: { userId: actor.userId }, select: { kind: true, key: true } }),
  ]);
  const sent = new Set(sentRows.map((r) => `${r.kind}|${r.key}`));
  const plan = planReminders({ now, prefs, tasks, sent });
  if (plan.quiet) return "quiet";
  const message = composeMessage(plan, prefs, now);
  if (!message || plan.claims.length === 0) return "nothing";

  try {
    await prisma.$transaction(plan.claims.map((c) => prisma.reminderSent.create({ data: { userId: actor.userId, kind: c.kind, key: c.key, sentAt: now } })));
  } catch {
    // Schon vermerkt (paralleler Lauf) — nichts doppelt senden.
    return "busy";
  }
  const res = await deliverToUser(actor.userId, message);
  if (res.delivered === 0 && res.transientFailure) {
    await prisma.reminderSent.deleteMany({
      where: { userId: actor.userId, OR: plan.claims.map((c) => ({ kind: c.kind, key: c.key })) },
    });
    return "failed";
  }
  return res.delivered > 0 ? "sent" : "failed";
}
