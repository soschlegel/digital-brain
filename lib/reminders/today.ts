/**
 * Zusammenfassung in der App: Bereich „Heute“ auf der Übersicht und der
 * Zähler überfälliger Aufgaben (Navigation, App-Symbol).
 *
 * Gleiche Auswahl wie die Erinnerungen (`relevance`): meine Aufgaben und —
 * wenn eingestellt — nicht zugewiesene an Orten, an denen ich mitarbeite.
 * „Heute“ zeigt auch stummgeschaltete Orte (Stummschalten betrifft nur
 * Mitteilungen); der Zähler folgt den Mitteilungen und lässt sie weg.
 */
import type { Actor } from "@/lib/access";
import { addDays, formatIsoDate, zonedDate, DEFAULT_TIME_ZONE } from "@/lib/dates/zone";
import { listTasks, type TaskItem } from "@/lib/tasks/service";

import { relevance } from "./plan";
import { getReminderPrefs } from "./settings";
import { editorPlaceKeys, placeKeyOf } from "./tasks";

export type TodayOverview = { today: TaskItem[]; overdue: TaskItem[]; next: TaskItem | null; appBadge: boolean };

async function relevantOpenTasks(actor: Actor, opts: { dueBefore?: string; ignoreMute: boolean }) {
  const [items, prefs, editor] = await Promise.all([
    listTasks(actor, { status: "open", limit: 1000, ...(opts.dueBefore ? { dueBefore: opts.dueBefore } : {}) }),
    getReminderPrefs(actor.userId),
    editorPlaceKeys(actor),
  ]);
  const relevant = items.filter((t) => {
    const key = placeKeyOf(t);
    return relevance({ mine: t.mine, unassigned: t.assignees.length === 0 && t.mentions.length === 0, editorHere: editor.has(key), placeKey: key }, prefs, { ignoreMute: opts.ignoreMute }) !== null;
  });
  return { relevant, prefs };
}

export async function todayOverview(actor: Actor, now = new Date(), timeZone = DEFAULT_TIME_ZONE): Promise<TodayOverview> {
  const today = formatIsoDate(zonedDate(now, timeZone));
  const { relevant, prefs } = await relevantOpenTasks(actor, { ignoreMute: true });
  const dated = relevant.filter((t) => t.dueDate);
  return {
    today: dated.filter((t) => t.dueDate === today),
    overdue: dated.filter((t) => t.dueDate! < today),
    next: dated.find((t) => t.dueDate! > today) ?? null,
    appBadge: prefs.appBadge,
  };
}

/** Zahl überfälliger Aufgaben für den Zähler (ohne stummgeschaltete Orte). */
export async function overdueCount(actor: Actor, now = new Date(), timeZone = DEFAULT_TIME_ZONE): Promise<{ count: number; appBadge: boolean }> {
  const yesterday = formatIsoDate(addDays(zonedDate(now, timeZone), -1));
  const { relevant, prefs } = await relevantOpenTasks(actor, { dueBefore: yesterday, ignoreMute: false });
  return { count: relevant.length, appBadge: prefs.appBadge };
}
