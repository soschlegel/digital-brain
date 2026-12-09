/**
 * KI-Vorschläge (Termine, Aufgaben) in der vorhandenen Liste „… erkannt“ —
 * bei Notizen (components/calendar/note-dates.tsx) und in der Erstauswertung
 * von Dateien und Links (components/insights/insight-panel.tsx). Deutlich als
 * „KI-Vorschlag“ gekennzeichnet, mit der Textstelle als Beleg, alles nur als
 * Text. Termine laufen durch denselben Bestätigungsdialog wie die der Regeln;
 * Aufgaben lassen sich mit einem Klick übernehmen oder verwerfen.
 */
import { CalendarDialog, type DirectWay, type DialogEvent } from "@/components/calendar/calendar-dialog";
import { DismissButton } from "@/components/calendar/dismiss-button";
import { markLabel, whenLabel } from "@/components/calendar/note-dates";
import { HelpLink } from "@/components/HelpLink";
import { formatDateTime } from "@/components/labels";
import { formatDateShort, parseIsoDate, zonedDate } from "@/lib/dates/zone";
import type { AiDateView, AiSuggestionsView, AiTaskView, SuggestSourceType } from "@/lib/llm/suggest";

import { AiTaskButtons } from "./ai-task-buttons";

export function AiBadge() {
  return (
    <span className="ml-1 rounded-full border border-accent-700/40 px-1.5 py-0.5 text-[0.7rem] text-accent-700" data-testid="ai-badge" title="Von einem KI-Endpunkt vorgeschlagen — bitte prüfen">
      KI-Vorschlag
    </span>
  );
}

function Evidence({ text }: { text: string }) {
  return (
    <span className="block text-xs text-muted [overflow-wrap:anywhere]" data-testid="ai-evidence">
      Beleg: „{text}“
    </span>
  );
}

/** Vorbelegung des Dialogs: Beleg als Auszug, dazu der Rücksprung. */
export function aiDialogEvent(d: AiDateView, backLine: string | null): DialogEvent {
  const description = [d.evidence !== d.title ? d.evidence : null, "(Vorschlag eines KI-Endpunkts)", backLine].filter(Boolean).join("\n\n");
  return { title: d.title, date: d.date, allDay: d.allDay, startTime: d.startTime, durationMinutes: d.durationMinutes, description };
}

export function AiDateRow({ d, subject, backLine, direct, canEdit, testId }: { d: AiDateView; subject: string; backLine: string | null; direct: DirectWay; canEdit: boolean; testId: string }) {
  return (
    <li className="flex flex-col gap-1 py-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3" data-testid={testId} data-ai="1">
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <span className="text-muted">{d.deadline ? "Frist erkannt" : "Termin erkannt"}: </span>
        <span className="font-medium" data-testid={`${testId}-when`}>
          {whenLabel(d)}
        </span>
        {" · "}
        <span data-testid={`${testId}-title`}>{d.title}</span>
        <AiBadge />
        <Evidence text={d.evidence} />
      </span>
      <span className="flex items-center gap-2">
        {d.mark && <span className="text-xs text-muted">{markLabel(d.mark)}</span>}
        <CalendarDialog
          subject={subject}
          suggestionKey={d.key}
          initial={aiDialogEvent(d, backLine)}
          direct={direct}
          canDismiss={canEdit && !d.mark}
          buttonLabel={d.mark ? "Erneut" : "In den Kalender"}
          buttonClassName={d.mark ? "link text-xs" : "btn"}
        />
        {!d.mark && canEdit && <DismissButton subject={subject} suggestionKey={d.key} />}
      </span>
    </li>
  );
}

export function AiTaskRow({ t, sourceType, sourceId, canEdit }: { t: AiTaskView; sourceType: SuggestSourceType; sourceId: string; canEdit: boolean }) {
  const due = t.due ? parseIsoDate(t.due) : null;
  return (
    <li className="flex flex-col gap-1 py-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3" data-testid="ai-task">
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <span className="text-muted">Aufgabe erkannt: </span>
        <span className="font-medium" data-testid="ai-task-text">
          {t.text}
        </span>
        {due && <span className="text-muted"> · bis {formatDateShort(due, zonedDate(new Date()).y)}</span>}
        <AiBadge />
        <Evidence text={t.evidence} />
      </span>
      {canEdit && <AiTaskButtons sourceType={sourceType} sourceId={sourceId} suggestionKey={t.key} />}
    </li>
  );
}

/** Herkunft unter der Liste: welcher Endpunkt, wann; Hinweis auf Fehler. */
export function AiFootnote({ ai }: { ai: AiSuggestionsView }) {
  if (ai.dates.length === 0 && ai.tasks.length === 0) return null;
  return (
    <p className="border-t border-line pt-2 text-xs text-muted" data-testid="ai-footnote">
      KI-Vorschläge von {ai.endpointName ?? "unbekannt"}
      {ai.model ? ` (Modell ${ai.model})` : ""}, {formatDateTime(ai.generatedAt)}. Können Fehler enthalten — eingetragen bzw. übernommen wird nur, was du bestätigst.{" "}
      <HelpLink to="kiVorschlaege" compact label="Wie entstehen KI-Vorschläge?" />
    </p>
  );
}
