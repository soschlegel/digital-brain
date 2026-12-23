/**
 * Wiedervorlagen als Mitteilung — Teil des vorhandenen Erinnerungslaufs
 * (Job `reminders.run`, lib/reminders/run.ts), keine eigene Infrastruktur.
 *
 * Gesendet wird nur, was die Person beim Setzen mit „auch als Mitteilung“
 * gewählt hat, GENAU EINMAL und nur AM TAG der Wiedervorlage: ab ihrer
 * Erinnerungszeit (fällt sie in die Ruhezeit, ab deren Ende) bis
 * Tagesende. Verpasst (Worker aus, kein Gerät) → keine Mitteilung später; der
 * Eintrag steht trotzdem unter „Wieder da“.
 *
 * Wie bei den Aufgaben: Rechte zum Zeitpunkt des Sendens (listResurfacing
 * filtert über lib/access), keine Mitteilungen aus ausgeblendeten oder
 * archivierten Projekten und aus Orten mit „Hier nicht erinnern“, Ruhezeit,
 * Vermerk in ReminderSent (Anlass `RESURFACE`, Schlüssel `<Art>:<Id>|<Tag>`)
 * VOR dem Senden, Rücknahme bei vorübergehendem Fehler.
 */
import type { Actor } from "@/lib/access";
import { formatIsoDate, zonedDate, DEFAULT_TIME_ZONE } from "@/lib/dates/zone";
import { quietProjectIds } from "@/lib/navigation/hidden";
import { prisma } from "@/lib/prisma";
import { deliverToUser } from "@/lib/push/subscriptions";
import { isQuiet, summaryTime, type ReminderPrefs } from "@/lib/reminders/plan";
import { placeKeyOf } from "@/lib/reminders/tasks";

import { composeResurfaceMessage } from "./message";
import { listResurfacing } from "./service";

export const RESURFACE_SENT_KIND = "RESURFACE";

export async function runResurfaceForUser(actor: Actor, prefs: ReminderPrefs, now: Date): Promise<"quiet" | "nothing" | "sent" | "failed" | "busy"> {
  const tz = DEFAULT_TIME_ZONE;
  if (isQuiet(now, prefs, tz)) return "quiet";
  const today = zonedDate(now, tz);
  if (now.getTime() < summaryTime(today, prefs, tz).getTime()) return "nothing";
  const iso = formatIsoDate(today);
  // Billige Vorprüfung: gibt es heute überhaupt etwas mit Mitteilung?
  const any = await prisma.resurface.count({ where: { userId: actor.userId, notify: true, showFrom: new Date(`${iso}T00:00:00.000Z`) } });
  if (any === 0) return "nothing";

  const [{ items }, quiet, sentRows] = await Promise.all([
    listResurfacing(actor, { due: true, now }),
    quietProjectIds(actor.userId),
    prisma.reminderSent.findMany({ where: { userId: actor.userId, kind: RESURFACE_SENT_KIND }, select: { key: true } }),
  ]);
  const sent = new Set(sentRows.map((r) => r.key));
  const todo = items
    .filter((it) => it.notify && it.iso === iso)
    // Archiviert (Topic oder Eintrag; archivierte Projekte stehen schon in `quiet`): keine Mitteilung.
    .filter((it) => !quiet.has(it.projectId) && !it.archived && !prefs.mutedPlaces.includes(placeKeyOf(it)))
    .map((it) => ({ it, key: `${it.type}:${it.id}|${iso}` }))
    .filter((x) => !sent.has(x.key));
  if (todo.length === 0) return "nothing";

  const message = composeResurfaceMessage(
    todo.map(({ it }) => ({ type: it.type, id: it.id, title: it.title, href: it.href, placeLabel: `${it.projectName}${it.topicName ? ` › ${it.topicName}` : ""}` })),
    prefs.showContent,
  );
  if (!message) return "nothing";
  try {
    await prisma.$transaction(todo.map((x) => prisma.reminderSent.create({ data: { userId: actor.userId, kind: RESURFACE_SENT_KIND, key: x.key, sentAt: now } })));
  } catch {
    // Schon vermerkt (paralleler Lauf) — nichts doppelt senden.
    return "busy";
  }
  const res = await deliverToUser(actor.userId, message);
  if (res.delivered === 0 && res.transientFailure) {
    await prisma.reminderSent.deleteMany({ where: { userId: actor.userId, kind: RESURFACE_SENT_KIND, key: { in: todo.map((x) => x.key) } } });
    return "failed";
  }
  return res.delivered > 0 ? "sent" : "failed";
}
