/**
 * Bereich „Heute“ der Übersicht: überfällig, heute fällig, als Nächstes —
 * meine Aufgaben und (wenn eingestellt) nicht zugewiesene aus Orten, in
 * denen ich mitarbeite (lib/reminders/today.ts). Teil der Aufgaben-Kachel;
 * was hier steht, zeigt die Liste darunter nicht noch einmal.
 */
import Link from "next/link";

import type { TaskCalendarRenderer } from "@/components/calendar/task-calendar";
import { HelpLink } from "@/components/HelpLink";
import { dueLabel, TaskRow } from "@/components/tasks/tasks-pages";
import { targetValue } from "@/lib/overview/service";
import { taskDisplayText } from "@/lib/tasks/display";
import type { TodayOverview } from "@/lib/reminders/today";

const MAX_ROWS = 6;

export function TodaySummary({ today, now, editable, calendar }: { today: TodayOverview; now: Date; editable: Set<string>; calendar: TaskCalendarRenderer }) {
  const rows = [...today.overdue, ...today.today];
  const shown = rows.slice(0, MAX_ROWS);
  return (
    <div className="flex scroll-mt-20 flex-col gap-3" id="heute" data-testid="overview-today">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="section-label">Heute</h2>
        <span className="flex items-center gap-3">
          <Link href="/einstellungen/erinnerungen" className="link text-sm">
            Erinnerungen
          </Link>
          <HelpLink to="heute" />
        </span>
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm" data-testid="overview-today-counts">
        <span data-testid="today-due-count">
          <strong>{today.today.length}</strong> heute fällig
        </span>
        <span className={today.overdue.length ? "text-danger" : ""} data-testid="today-overdue-count">
          <strong>{today.overdue.length}</strong> überfällig
        </span>
      </p>
      {rows.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface dark:border-transparent" data-testid="overview-today-list">
          {shown.map((t) => (
            <TaskRow key={t.id} t={t} now={now} canEdit={editable.has(targetValue(t.projectId, t.topicId))} showPlace="full" extra={calendar(t)} />
          ))}
        </ul>
      )}
      {rows.length > MAX_ROWS && <p className="text-xs text-muted">… und {rows.length - MAX_ROWS} weitere — siehe Reiter „Aufgaben“ der Projekte.</p>}
      {today.next ? (
        <p className="text-sm [overflow-wrap:anywhere]" data-testid="overview-today-next">
          <span className="text-muted">Als Nächstes: </span>
          <Link href={today.next.href} className="link">
            {taskDisplayText(today.next)}
          </Link>
          <span className="text-muted"> · {dueLabel(today.next, now)}</span>
        </p>
      ) : (
        rows.length === 0 && <p className="text-sm muted">Nichts Fälliges für dich. Aufgaben mit Datum und @dir erscheinen hier.</p>
      )}
    </div>
  );
}
