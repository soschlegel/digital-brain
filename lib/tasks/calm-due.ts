/**
 * Ruhige Fälligkeit für die ruhige Startansicht (docs/komponenten/uebersicht.md#ruhige-startansicht):
 * „heute“, „heute 15:00“, „seit gestern“, „seit 12.12.“ — ohne „überfällig“
 * und ohne Alarmfarbe. Rein (tests/misc/calm-overview.test.ts).
 */
import { diffDays, formatDateShort, parseIsoDate, zonedDate } from "@/lib/dates/zone";

export function calmDueLabel(t: { dueDate: string | null; dueTime: string | null }, now = new Date()): string | null {
  const d = t.dueDate ? parseIsoDate(t.dueDate) : null;
  if (!d) return null;
  const today = zonedDate(now);
  const days = diffDays(d, today);
  // Zukunft kommt in der ruhigen Ansicht nicht vor; falls doch, schlicht das Datum.
  if (days < 0) return `${formatDateShort(d, today.y)}${t.dueTime ? ` ${t.dueTime}` : ""}`;
  if (days === 0) return `heute${t.dueTime ? ` ${t.dueTime}` : ""}`;
  // Ohne Wochentag: „seit 2.12.“ liest sich ruhiger als „seit Mo, 2.12.“ (Jahr nur, wenn es ein anderes ist).
  return days === 1 ? "seit gestern" : `seit ${d.d}.${d.m}.${d.y !== today.y ? d.y : ""}`;
}
