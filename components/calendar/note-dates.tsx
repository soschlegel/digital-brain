/**
 * Dezenter Hinweis in der gelesenen Notiz: „Termin erkannt: So, 30.11. ·
 * Besuch Eltern — In den Kalender“. Mehrere Treffer als kurze Liste
 * (höchstens 5). Schon Eingetragenes zeigt „Im Kalender“; „Kein Termin“
 * (EDITOR) blendet einen Vorschlag für alle aus.
 *
 * Darunter, wo am Ort eingeschaltet, die Vorschläge des KI-Endpunkts
 * (lib/llm/suggest.ts): zusätzliche Termine (gleiche Tage zeigt nur die
 * Regel) und Aufgaben zum Übernehmen — gekennzeichnet als „KI-Vorschlag“.
 */
import { AiDateRow, AiFootnote, AiTaskRow } from "@/components/llm/ai-suggestions";
import type { Actor } from "@/lib/access";
import { noteAbsoluteUrl, noteDateSuggestions, type CalendarMark, type DateSuggestion } from "@/lib/calendar/suggest";
import { formatDateShort, parseIsoDate, zonedDate } from "@/lib/dates/zone";
import { getAiSuggestions } from "@/lib/llm/suggest";

import { CalendarDialog, type DialogEvent } from "./calendar-dialog";
import { DismissButton } from "./dismiss-button";
import { directWayFor } from "./direct-way";

const MAX_SHOWN = 5;

export function whenLabel(s: { date: string; startTime: string | null; endTime?: string | null }, now = new Date()): string {
  const d = parseIsoDate(s.date)!;
  return `${formatDateShort(d, zonedDate(now).y)}${s.startTime ? ` ${s.startTime}${s.endTime ? `–${s.endTime}` : ""}` : ""}`;
}

export function markLabel(m: CalendarMark): string {
  const way = m.way === "GOOGLE" ? "direkt eingetragen" : m.way === "ICS" ? "als .ics geladen" : "über den Google-Link";
  return `Im Kalender · ${way}${m.who ? ` von ${m.who}` : ""}`;
}

export function dialogEvent(s: Pick<DateSuggestion, "title" | "date" | "allDay" | "startTime" | "durationMinutes" | "excerpt">, noteUrl: string): DialogEvent {
  const description = [s.excerpt && s.excerpt !== s.title ? s.excerpt : null, noteUrl ? `Notiz: ${noteUrl}` : null].filter(Boolean).join("\n\n");
  return { title: s.title, date: s.date, allDay: s.allDay, startTime: s.startTime, durationMinutes: s.durationMinutes, description };
}

export async function NoteDateSuggestions({ actor, note }: { actor: Actor; note: { id: string; projectId: string; topicId: string | null; canEdit: boolean } }) {
  // Auch ausgeblendete Regel-Vorschläge holen: Ein KI-Vorschlag für denselben Tag soll nicht wieder auftauchen.
  const all = await noteDateSuggestions(actor, note.id, { includeDismissed: true });
  const suggestions = all.filter((s) => s.mark?.way !== "DISMISSED").slice(0, MAX_SHOWN);
  const ai = await getAiSuggestions(actor, "NOTE", note.id, { ruleDates: all });
  const aiDates = ai.dates.slice(0, Math.max(0, MAX_SHOWN - suggestions.length));
  if (suggestions.length === 0 && aiDates.length === 0 && ai.tasks.length === 0) return null;
  const [url, direct] = await Promise.all([noteAbsoluteUrl(note), directWayFor(actor, note)]);
  return (
    // Eine aufklappbare Zeile statt einer Karte je Termin: Der Notiztext steht
    // vorne, die Vorschläge sind einen Klick entfernt (ohne JavaScript per <details>).
    <details className="group rounded-lg border border-line bg-bg px-4 py-2 text-sm" aria-label="Erkannte Termine" data-testid="date-suggestions">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-muted hover:text-ink sm:min-h-0 [&::-webkit-details-marker]:hidden" data-testid="date-suggestions-summary">
        <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" className="shrink-0 transition-transform group-open:rotate-90">
          <path d="m8 5 5 5-5 5" />
        </svg>
        <span>{suggestionsSummary([...suggestions, ...aiDates], ai.tasks.length)}</span>
      </summary>
      <ul className="mt-1 flex flex-col divide-y divide-line border-t border-line">
        {suggestions.map((s) => (
          // Schmal untereinander (Text in voller Breite), breit in einer Zeile.
          <li key={s.key} className="flex flex-col gap-1 py-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3" data-testid="date-suggestion">
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <span className="text-muted">{s.deadline ? "Frist erkannt" : "Termin erkannt"}: </span>
              <span className="font-medium" data-testid="date-suggestion-when">
                {whenLabel(s)}
              </span>
              {" · "}
              <span data-testid="date-suggestion-title">{s.title}</span>
            </span>
            {/* Feste Reihenfolge der Kinder: Der Dialog bleibt nach dem Eintragen offen (kein Neuaufbau). */}
            <span className="flex items-center gap-2">
              {s.mark && (
                <span className="text-xs text-muted" data-testid="date-suggestion-mark">
                  {s.mark.eventUrl ? (
                    <a href={s.mark.eventUrl} target="_blank" rel="noopener noreferrer" className="link">
                      {markLabel(s.mark)} ↗
                    </a>
                  ) : (
                    markLabel(s.mark)
                  )}
                </span>
              )}
              <CalendarDialog
                subject={note.id}
                suggestionKey={s.key}
                initial={dialogEvent(s, url)}
                direct={direct(note.id, s.key)}
                canDismiss={note.canEdit && !s.mark}
                buttonLabel={s.mark ? "Erneut" : "In den Kalender"}
                buttonClassName={s.mark ? "link text-xs" : "btn"}
              />
              {!s.mark && note.canEdit && <DismissButton subject={note.id} suggestionKey={s.key} />}
            </span>
          </li>
        ))}
        {aiDates.map((d) => (
          <AiDateRow key={d.key} d={d} subject={note.id} backLine={url ? `Notiz: ${url}` : null} direct={direct(note.id, d.key)} canEdit={note.canEdit && ai.canEdit} testId="date-suggestion" />
        ))}
        {ai.tasks.map((t) => (
          <AiTaskRow key={t.key} t={t} sourceType="NOTE" sourceId={note.id} canEdit={ai.canEdit} />
        ))}
      </ul>
      <AiFootnote ai={{ ...ai, dates: aiDates }} />
    </details>
  );
}

/** „2 Termine erkannt“, „1 Termin und 1 Frist erkannt“, „1 Termin, 1 Frist und 2 Aufgaben erkannt“ (+ „· alle im Kalender“). */
export function suggestionsSummary(list: Array<Pick<DateSuggestion, "deadline"> & { mark: unknown }>, tasks = 0): string {
  const deadlines = list.filter((s) => s.deadline).length;
  const dates = list.length - deadlines;
  const parts = [
    dates > 0 ? `${dates} ${dates === 1 ? "Termin" : "Termine"}` : null,
    deadlines > 0 ? `${deadlines} ${deadlines === 1 ? "Frist" : "Fristen"}` : null,
    tasks > 0 ? `${tasks} ${tasks === 1 ? "Aufgabe" : "Aufgaben"}` : null,
  ].filter((p): p is string => Boolean(p));
  const joined = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} und ${parts[parts.length - 1]}` : parts.join("");
  const done = list.length > 0 && tasks === 0 && list.every((s) => s.mark) ? " · alle im Kalender" : "";
  return `${joined} erkannt${done}`;
}
