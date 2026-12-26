/**
 * „In den Kalender“ an Aufgaben mit Fälligkeit (Liste und Übersicht).
 * Derselbe Dialog und derselbe Merker (`task:<id>`) wie in der Notiz.
 */
import type { Actor } from "@/lib/access";
import { loadMarks, noteAbsoluteUrl } from "@/lib/calendar/suggest";
import { cleanTitle } from "@/lib/dates/parse";
import type { TaskItem } from "@/lib/tasks/service";

import { CalendarAddIcon } from "@/components/shell/icons";

import { CalendarDialog } from "./calendar-dialog";
import { directWayFor } from "./direct-way";
import { dialogEvent, markLabel } from "./note-dates";

export type TaskCalendarRenderer = (t: TaskItem) => React.ReactNode;

/**
 * Knopf je Aufgabe. In Listen ein Symbol mit zugänglichem Namen und Tooltip
 * (die Zeile soll nur einen auffälligen Anker haben, den Aufgabentext);
 * `text`: breit ausgeschrieben, für die Detailansicht.
 */
export async function taskCalendarButtons(actor: Actor, items: readonly TaskItem[], { text = false }: { text?: boolean } = {}): Promise<TaskCalendarRenderer> {
  const due = items.filter((t) => t.dueDate && !t.done);
  const marks = await loadMarks([...new Set(due.map((t) => t.noteId))]);
  const urls = new Map<string, string>();
  const directs = new Map<string, Awaited<ReturnType<typeof directWayFor>>>();
  for (const t of due) {
    if (!urls.has(t.noteId)) urls.set(t.noteId, await noteAbsoluteUrl({ id: t.noteId, projectId: t.projectId, topicId: t.topicId }));
    const pk = `${t.projectId}|${t.topicId ?? ""}`;
    if (!directs.has(pk)) directs.set(pk, await directWayFor(actor, { projectId: t.projectId, topicId: t.topicId }));
  }
  const Render: TaskCalendarRenderer = (t) => {
    if (!t.dueDate || t.done) return null;
    const key = `task:${t.id}`;
    const mark = marks.get(`${t.noteId}|${key}`);
    if (mark?.way === "DISMISSED") return null;
    const markNode = mark ? (
      <span data-testid="task-calendar-mark">
        {mark.eventUrl ? (
          <a href={mark.eventUrl} target="_blank" rel="noopener noreferrer" className={text ? "link" : "hover:text-ink hover:underline focus-visible:underline"}>
            {markLabel(mark)} ↗
          </a>
        ) : (
          markLabel(mark)
        )}
      </span>
    ) : null;
    const at = t.dueText ? t.text.indexOf(t.dueText) : -1;
    const title = (at >= 0 ? cleanTitle(t.text, [{ start: at, end: at + t.dueText!.length }]) : t.text) || t.text;
    const ev = dialogEvent(
      { title, date: t.dueDate, allDay: !t.dueTime, startTime: t.dueTime, durationMinutes: 60, excerpt: t.text },
      urls.get(t.noteId) ?? "",
    );
    // Feste Reihenfolge: Der offene Dialog bleibt nach dem Eintragen bestehen.
    return (
      <>
        {markNode}
        <CalendarDialog
          subject={t.noteId}
          suggestionKey={key}
          initial={ev}
          direct={directs.get(`${t.projectId}|${t.topicId ?? ""}`)!(t.noteId, key)}
          buttonLabel={
            text ? (
              <>
                <CalendarAddIcon className="sm:hidden" />
                <span className="max-sm:sr-only">{mark ? "Erneut" : "In den Kalender"}</span>
              </>
            ) : (
              <>
                <CalendarAddIcon />
                <span className="sr-only">{mark ? "Erneut in den Kalender" : "In den Kalender"}</span>
              </>
            )
          }
          buttonTitle={mark ? "Erneut in den Kalender" : "In den Kalender"}
          buttonClassName={
            text
              ? "link inline-flex items-center max-sm:h-11 max-sm:w-11 max-sm:shrink-0 max-sm:justify-center"
              : "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded hover:text-ink sm:h-7 sm:w-7 sm:hover:bg-surface-2"
          }
        />
      </>
    );
  };
  return Render;
}
