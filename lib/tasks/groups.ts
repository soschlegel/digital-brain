/**
 * Gruppen der Aufgabenansicht nach Fälligkeit — rein, für Seiten und Tests.
 * „Heute“ und „Nächste 7 Tage“ gelten in der Zeitzone der Instanz.
 *
 * Bewusst ein gleitendes Fenster statt der Kalenderwoche (Mo–So): Sonst
 * stünde am Sonntag die Aufgabe für Montag schon unter „Später“.
 */
import { diffDays, formatIsoDate, parseIsoDate, zonedDate, DEFAULT_TIME_ZONE } from "@/lib/dates/zone";

export type TaskGroupKey = "overdue" | "today" | "next7" | "later" | "none" | "done";

/** Länge des Fensters „Nächste 7 Tage“ (morgen bis heute + 7). */
export const NEXT_DAYS = 7;

export const TASK_GROUP_LABEL: Record<TaskGroupKey, string> = {
  overdue: "Überfällig",
  today: "Heute",
  next7: "Nächste 7 Tage",
  later: "Später",
  none: "Ohne Datum",
  done: "Erledigt",
};

export const TASK_GROUP_ORDER: readonly TaskGroupKey[] = ["overdue", "today", "next7", "later", "none", "done"];

export function taskGroupOf(t: { done: boolean; dueDate: string | null }, now: Date, timeZone = DEFAULT_TIME_ZONE): TaskGroupKey {
  if (t.done) return "done";
  const due = t.dueDate ? parseIsoDate(t.dueDate) : null;
  if (!due) return "none";
  const today = zonedDate(now, timeZone);
  const d = diffDays(today, due);
  if (d < 0) return "overdue";
  if (d === 0) return "today";
  return d <= NEXT_DAYS ? "next7" : "later";
}

export function groupTasks<T extends { done: boolean; dueDate: string | null }>(items: readonly T[], now: Date): Array<{ key: TaskGroupKey; items: T[] }> {
  const map = new Map<TaskGroupKey, T[]>();
  for (const t of items) {
    const k = taskGroupOf(t, now);
    map.set(k, [...(map.get(k) ?? []), t]);
  }
  return TASK_GROUP_ORDER.filter((k) => map.has(k)).map((key) => ({ key, items: map.get(key)! }));
}

/** Heutiger Tag als „YYYY-MM-DD“ (Zeitzone der Instanz). */
export function todayIso(now = new Date()): string {
  return formatIsoDate(zonedDate(now));
}
