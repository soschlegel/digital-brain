/**
 * Zusammenfassung in der App: Bereich „Heute“ auf der Übersicht und der
 * Zähler überfälliger Aufgaben (Navigation, App-Symbol).
 *
 * Gleiche Auswahl wie die Erinnerungen (`relevance`): meine Aufgaben und —
 * wenn eingestellt — nicht zugewiesene an Orten, an denen ich mitarbeite.
 * „Heute“ zeigt auch stummgeschaltete Orte (Stummschalten betrifft nur
 * Mitteilungen); der Zähler folgt den Mitteilungen und lässt sie weg.
 */
import { cache } from "react";

import type { Actor } from "@/lib/access";
import { addDays, formatIsoDate, zonedDate, DEFAULT_TIME_ZONE } from "@/lib/dates/zone";
import { quietProjectIdsOfRender } from "@/lib/navigation/hidden";
import { listOpenTasksOfRender, listTasks, type TaskItem } from "@/lib/tasks/service";

import { relevance } from "./plan";
import { getReminderPrefs } from "./settings";
import { editorPlaceKeys, placeKeyOf } from "./tasks";

export type TodayOverview = { today: TaskItem[]; overdue: TaskItem[]; next: TaskItem | null; appBadge: boolean };

/** Layout-Zähler und „Heute“ brauchen dieselben Einstellungen: je Seitendarstellung einmal (React `cache`). */
const reminderPrefsOfRender = cache(getReminderPrefs);

/**
 * Ohne `dueBefore` (für „Heute“) aus dem gemeinsamen Bestand der Übersicht
 * (`listOpenTasksOfRender`); mit `dueBefore` (Zähler, App-Symbol) eine
 * eigene, schmalere Abfrage — die läuft auf jeder Seite, der volle Bestand
 * nur auf der Übersicht.
 */
async function relevantOpenTasks(actor: Actor, opts: { dueBefore?: string; ignoreMute: boolean }) {
  // Ausgeblendete und archivierte Projekte gehören nicht zu „Heute“ (lib/navigation/hidden.ts).
  const dueBefore = opts.dueBefore;
  const [items, prefs, editor] = await Promise.all([
    dueBefore
      ? quietProjectIdsOfRender(actor.userId).then((quiet) => listTasks(actor, { status: "open", limit: 1000, excludeProjectIds: [...quiet], dueBefore }))
      : listOpenTasksOfRender(actor),
    reminderPrefsOfRender(actor.userId),
    editorPlaceKeys(actor),
  ]);
  const relevantFor = (ignoreMute: boolean) =>
    items.filter((t) => {
      const key = placeKeyOf(t);
      return relevance({ mine: t.mine, unassigned: t.assignees.length === 0 && t.mentions.length === 0, editorHere: editor.has(key), placeKey: key }, prefs, { ignoreMute }) !== null;
    });
  return { relevant: relevantFor(opts.ignoreMute), relevantFor, prefs };
}

/**
 * Zähler der Navigation mit EINER Abfrage: heute fällig und überfällig wie
 * „Heute“ auf der Übersicht (auch stumme Orte) sowie überfällig wie der
 * bisherige Zähler (ohne stumme Orte, auch fürs App-Symbol).
 */
export async function navTaskCounts(
  actor: Actor,
  now = new Date(),
  timeZone = DEFAULT_TIME_ZONE,
): Promise<{ dueToday: number; overdueAll: number; overdue: number; appBadge: boolean }> {
  const today = formatIsoDate(zonedDate(now, timeZone));
  const { relevantFor, prefs } = await relevantOpenTasks(actor, { dueBefore: today, ignoreMute: true });
  const all = relevantFor(true).filter((t) => t.dueDate);
  return {
    dueToday: all.filter((t) => t.dueDate === today).length,
    overdueAll: all.filter((t) => t.dueDate! < today).length,
    overdue: relevantFor(false).filter((t) => t.dueDate && t.dueDate < today).length,
    appBadge: prefs.appBadge,
  };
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
