import Link from "next/link";

import { taskCalendarButtons } from "@/components/calendar/task-calendar";
import { RecentList } from "@/components/overview/recent-list";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { lockOf, TaskRow } from "@/components/tasks/tasks-pages";
import { RowList, Section } from "@/components/ui/rows";
import type { Actor } from "@/lib/access";
import { BOOKMARK_EVENTS } from "@/lib/bookmarks/events";
import { listNoteTargets, listRecentChanges, targetValue } from "@/lib/overview/service";
import { listTasks } from "@/lib/tasks/service";

const RECENT_LIMIT = 6;
const TASK_LIMIT = 5;

/**
 * Inhalt der Übersicht eines Orts (Projekt samt sichtbaren Topics bzw. ein
 * Topic): zuletzt Geändertes und offene Aufgaben, kurz. Gefiltert über die
 * Dienste (lib/overview, lib/tasks → readableWhere in lib/access). Ohne
 * Leserecht am Projekt selbst (nur einzelne Topics) zeigt das Projekt nur
 * Änderungen und Aufgaben dieser Topics — dieselben Filter wie überall.
 */
export async function PlaceActivity({
  actor,
  projectId,
  topicId,
  tasksHref,
  createBase = null,
  archived = false,
}: {
  actor: Actor;
  projectId: string;
  /** undefined = Projekt samt sichtbaren Topics. */
  topicId?: string;
  /** Link „Alle Aufgaben“ (Reiter), null = kein Reiter (nur einzelne Topics). */
  tasksHref: string | null;
  /**
   * Adresse des Orts (`/projekte/<p>[/topics/<t>]`), wenn hier angelegt werden
   * darf — Schreibrecht nach lib/access, archiviert also nie. Dann zeigt ein
   * leerer Ort „Neue Notiz“ und „Datei hochladen“ statt nur eines Satzes.
   */
  createBase?: string | null;
  /** Projekt oder Topic archiviert — gesperrte Aufgaben nennen dann diesen Grund. */
  archived?: boolean;
}) {
  const now = new Date();
  const [recent, tasks, targets] = await Promise.all([
    listRecentChanges(actor, { limit: RECENT_LIMIT, place: { projectId, ...(topicId ? { topicId } : {}) } }),
    listTasks(actor, { projectId, ...(topicId ? { topicId } : {}), status: "open", limit: TASK_LIMIT }),
    listNoteTargets(actor),
  ]);
  // Abhaken nur mit Schreibrecht am Ort der Aufgabe (je Topic verschieden), wie im Reiter „Aufgaben“.
  const editable = new Set(targets.map((t) => t.value));
  const calendar = await taskCalendarButtons(actor, tasks);
  return (
    <div className="grid items-start gap-6 2xl:grid-cols-2">
      <Section title="Zuletzt geändert" testId="place-recent">
        <RecentList
          items={recent}
          now={now}
          selfId={actor.userId}
          empty={
            <div className="flex flex-col gap-3" data-testid="place-empty">
              <p className="muted">
                {createBase ? `Hier ist noch nichts. Leg die erste Notiz an oder lade eine Datei hoch.` : `Hier ist noch nichts.`}
              </p>
              {createBase && (
                <div className="flex flex-wrap gap-2">
                  <Link href={`${createBase}/notizen/neu`} className="btn-primary" data-testid="place-empty-new-note">
                    Neue Notiz
                  </Link>
                  <Link href={`${createBase}/dateien`} className="btn" data-testid="place-empty-upload">
                    Datei hochladen
                  </Link>
                </div>
              )}
            </div>
          }
        />
      </Section>
      <Section
        title="Offene Aufgaben"
        testId="place-tasks"
        action={
          tasksHref && tasks.length > 0 ? (
            <Link href={tasksHref} className="link text-sm">
              Alle Aufgaben
            </Link>
          ) : undefined
        }
      >
        {tasks.length === 0 ? (
          <p className="muted text-sm" data-testid="place-tasks-empty">
            {/* Der Tipp nur, wo man hier auch Notizen schreiben kann — nicht im Archiv, nicht für reine Leser. */}
            {createBase ? "Keine offenen Aufgaben. Eine Zeile wie „- [ ] Angebot einholen bis @Freitag“ in einer Notiz wird zur Aufgabe." : "Keine offenen Aufgaben."}
          </p>
        ) : (
          <RowList testId="place-task-list">
            {tasks.map((t) => {
              const canEdit = editable.has(targetValue(t.projectId, t.topicId));
              return <TaskRow key={t.id} t={t} now={now} canEdit={canEdit} lock={lockOf(canEdit, archived)} showPlace={!topicId} extra={calendar(t)} />;
            })}
          </RowList>
        )}
      </Section>
      <LiveRefresh
        types={["note.created", "note.updated", "note.moved", "note.deleted", "file.created", "file.updated", "file.moved", "file.deleted", "diagram.created", "diagram.updated", "diagram.moved", "diagram.deleted", ...BOOKMARK_EVENTS, "git.pushed"]}
        projectId={projectId}
        {...(topicId ? { topicId } : {})}
        delayMs={800}
      />
    </div>
  );
}
