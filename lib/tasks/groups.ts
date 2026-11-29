/**
 * Gruppen der Aufgabenansicht nach Fälligkeit — rein, für Seiten und Tests.
 * „Heute“ und „diese Woche“ (bis Sonntag) gelten in der Zeitzone der Instanz.
 */
import { addDays, diffDays, formatIsoDate, isoWeekday, parseIsoDate, zonedDate, DEFAULT_TIME_ZONE } from "@/lib/dates/zone";

export type TaskGroupKey = "overdue" | "today" | "week" | "later" | "none" | "done";

export const TASK_GROUP_LABEL: Record<TaskGroupKey, string> = {
  overdue: "Überfällig",
  today: "Heute",
  week: "Diese Woche",
  later: "Später",
  none: "Ohne Datum",
  done: "Erledigt",
};

export const TASK_GROUP_ORDER: readonly TaskGroupKey[] = ["overdue", "today", "week", "later", "none", "done"];

export function taskGroupOf(t: { done: boolean; dueDate: string | null }, now: Date, timeZone = DEFAULT_TIME_ZONE): TaskGroupKey {
  if (t.done) return "done";
  const due = t.dueDate ? parseIsoDate(t.dueDate) : null;
  if (!due) return "none";
  const today = zonedDate(now, timeZone);
  const d = diffDays(today, due);
  if (d < 0) return "overdue";
  if (d === 0) return "today";
  const sunday = addDays(today, 7 - isoWeekday(today));
  return diffDays(due, sunday) >= 0 ? "week" : "later";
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
