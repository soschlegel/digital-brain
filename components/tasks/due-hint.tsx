"use client";

import { diffDays, formatDateShort, parseIsoDate, zonedDate } from "@/lib/dates/zone";
import { markSuggestedDue, readTaskDates } from "@/lib/tasks/due";

const NEAR = ["heute", "morgen", "übermorgen"];

/**
 * Unter einem Eingabefeld für Aufgaben: Steht im Text ein Datum ohne `@`,
 * bietet er es als Fälligkeit an („Fällig morgen, Di 29.12.?“); ein Tipp setzt
 * das `@` in den Text. Ohne Tipp bleibt die Aufgabe ohne Fälligkeit. Ob ein
 * `@Wort` ein Mitglied meint, weiß erst der Server.
 */
export function DueHint({ text, onMark, className = "" }: { text: string; onMark: (text: string) => void; className?: string }) {
  if (!text.trim()) return null;
  const now = new Date();
  const hit = readTaskDates(text, { reference: now }).suggestion;
  const day = hit && parseIsoDate(hit.date);
  if (!hit || !day) return null;
  const today = zonedDate(now);
  const near = NEAR[diffDays(today, day)];
  return (
    <p className={`text-sm ${className}`} data-testid="due-hint">
      <button
        type="button"
        className="link inline-flex min-h-11 items-center text-left sm:min-h-6"
        title="Setzt ein @ vor das Datum. Ohne @ bleibt die Aufgabe ohne Fälligkeit."
        // Fokus (und am Handy die Tastatur) bleibt im Textfeld.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          const marked = markSuggestedDue(text, { reference: new Date() });
          if (marked) onMark(marked);
        }}
        data-testid="due-hint-accept"
      >
        Fällig {near ? `${near}, ` : ""}
        {formatDateShort(day, today.y).replace(",", "")}
        {hit.startTime ? ` ${hit.startTime}` : ""}?
      </button>
    </p>
  );
}
