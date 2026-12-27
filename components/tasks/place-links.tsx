/**
 * Verknüpfungen von Aufgaben mit Projekten und Topics
 * (docs/komponenten/aufgaben.md#verknüpfte-projekte): Abschnitt der
 * Detailansicht, Rückverweis am Ziel und verwaiste in der gelesenen Notiz.
 * Rechte: lib/tasks/place-links.ts über lib/access.
 */
import { assignPlaceLinksAction, deletePlaceLinksAction } from "@/app/(app)/projekte/task-actions";
import { ActionForm } from "@/components/action-form";
import { ArchivedBadge } from "@/components/archived-badge";
import { taskCalendarButtons } from "@/components/calendar/task-calendar";
import { HelpLink } from "@/components/HelpLink";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { LockIcon } from "@/components/shell/icons";
import { ProjectTile } from "@/components/shell/project-color";
import { Row, RowIcon, RowList, Section } from "@/components/ui/rows";
import type { Actor } from "@/lib/access";
import { loadLinkChoices } from "@/lib/places/choices";
import { getTaskPlaceLinks, listOrphanPlaceLinks, listTasksLinkedTo, type LinkedPlace, type PlaceLinks } from "@/lib/tasks/place-links";
import { listTasks } from "@/lib/tasks/service";

import { PlaceLinkForm, PlaceUnlinkButton } from "./place-link-form";
import { TASK_EVENTS, TaskRow } from "./tasks-pages";

const labelOf = (p: LinkedPlace) => (p.topicName ? `${p.projectName} › ${p.topicName}` : p.projectName);

/** Zeilen der Ziele. Nicht freigegebene tragen bewusst nichts, was das Ziel verrät — auch keine Id im HTML. */
function PlaceLinkRows({ links, action }: { links: PlaceLinks; action?: (p: LinkedPlace) => React.ReactNode }) {
  return (
    <RowList testId="place-links">
      {links.places.map((p) => (
        <Row
          key={`${p.projectId}/${p.topicId ?? ""}`}
          testId="place-link"
          href={p.href}
          icon={<ProjectTile color={p.color} icon={p.icon} name={p.projectName} size="md" />}
          title={labelOf(p)}
          aside={
            (p.archived || action) && (
              <>
                {p.archived && <ArchivedBadge compact />}
                {action?.(p)}
              </>
            )
          }
        />
      ))}
      {Array.from({ length: links.notShared }, (_, i) => (
        <Row
          key={`nicht-freigegeben-${i}`}
          testId="place-link-hidden"
          icon={
            <RowIcon className="text-muted">
              <LockIcon />
            </RowIcon>
          }
          title={<span className="font-normal text-muted">nicht freigegeben</span>}
        />
      ))}
    </RowList>
  );
}

/** Abschnitt „Verknüpfte Projekte“ der Detailansicht einer Aufgabe. */
export async function TaskPlaceLinks({ actor, taskId, canEdit }: { actor: Actor; taskId: string; canEdit: boolean }) {
  const links = await getTaskPlaceLinks(actor, taskId);
  const choices = canEdit ? await loadLinkChoices(actor, links.places) : [];
  const empty = links.places.length + links.notShared === 0;
  return (
    <section aria-labelledby="verknuepfte-projekte" className="card flex min-w-0 flex-col gap-3" data-testid="task-place-links">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id="verknuepfte-projekte" tabIndex={-1} className="text-lg font-semibold outline-none">
          Verknüpfte Projekte
        </h2>
        <HelpLink to="aufgabeVerknuepfung" compact />
      </div>
      {empty ? (
        <p className="muted" data-testid="place-links-empty">
          {canEdit ? "Noch keine. Wird aus der Aufgabe ein eigenes Projekt oder Topic, verknüpfe es hier. Dort steht dann auch die Aufgabe." : "Keine verknüpften Projekte."}
        </p>
      ) : (
        <PlaceLinkRows links={links} action={canEdit ? (p) => <PlaceUnlinkButton taskId={taskId} target={{ projectId: p.projectId, topicId: p.topicId }} label={labelOf(p)} /> : undefined} />
      )}
      {choices.length > 0 && <PlaceLinkForm taskId={taskId} projects={choices} />}
    </section>
  );
}

/**
 * Rückverweis „Verknüpfte Aufgaben“ auf der Übersicht eines Projekts bzw.
 * Topics. Ohne lesbare Aufgabe entfällt der Abschnitt, die Aktualisierung
 * bleibt: Die erste Verknüpfung soll auch im offenen Fenster erscheinen.
 */
export async function LinkedTasks({ actor, projectId, topicId = null }: { actor: Actor; projectId: string; topicId?: string | null }) {
  const { items, total } = await listTasksLinkedTo(actor, { projectId, topicId });
  const linkedTo = { projectId, topicId };
  if (items.length === 0) return <LiveRefresh types={["task.linked"]} linkedTo={linkedTo} />;
  const now = new Date();
  const calendar = await taskCalendarButtons(actor, items);
  return (
    <Section title="Verknüpfte Aufgaben" testId="linked-tasks" action={<HelpLink to="aufgabeVerknuepfung" compact />}>
      <RowList testId="linked-task-list">
        {items.map((t) => (
          <TaskRow key={t.id} t={t} now={now} canEdit={t.canEdit} lock={t.lock} showPlace="full" extra={calendar(t)} boxPrefix="verknuepft" />
        ))}
      </RowList>
      {total > items.length && (
        <p className="muted text-sm">
          Gezeigt werden die ersten {items.length} von {total}.
        </p>
      )}
      {/* Die Aufgaben liegen meist in anderen Projekten, die Aktualisierung der Übersicht erfasst sie nicht. */}
      <LiveRefresh types={[...TASK_EVENTS, "task.linked"]} ids={[...new Set(items.map((t) => t.noteId))]} linkedTo={linkedTo} />
    </Section>
  );
}

/** Verwaiste Verknüpfungen in der gelesenen Notiz, wie „Anmerkungen ohne Aufgabe“. Nur sichtbar, wenn es welche gibt. */
export async function OrphanPlaceLinkGroups({ actor, note }: { actor: Actor; note: { id: string; canEdit: boolean } }) {
  const groups = await listOrphanPlaceLinks(actor, note.id);
  if (groups.length === 0) return null;
  const tasks = note.canEdit ? (await listTasks(actor, { noteId: note.id, status: "all" })).sort((a, b) => a.line - b.line) : [];
  return (
    <section className="card flex min-w-0 flex-col gap-3" aria-labelledby="verknuepfungen-ohne-aufgabe" data-testid="orphan-place-links">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="verknuepfungen-ohne-aufgabe" className="font-semibold">
          Verknüpfungen ohne Aufgabe <span className="font-normal text-muted">({groups.length})</span>
        </h3>
        <HelpLink to="aufgabeVerknuepfung" compact />
      </div>
      <p className="muted">Die Aufgabe dazu wurde in der Notiz gelöscht oder ganz neu geschrieben.</p>
      <ul className="flex min-w-0 flex-col divide-y divide-line">
        {groups.map((g) => (
          <li key={g.taskText} className="flex min-w-0 flex-col gap-3 py-3 first:pt-0 last:pb-0" data-testid="orphan-place-link">
            <p className="text-sm text-muted [overflow-wrap:anywhere]">
              Früher bei: <span className="font-medium text-ink">{g.taskText}</span>
            </p>
            <PlaceLinkRows links={g} />
            {note.canEdit && (
              <div className="flex flex-wrap items-end gap-3">
                {tasks.length > 0 && (
                  <ActionForm action={assignPlaceLinksAction.bind(null, note.id, g.taskText)} submitLabel="Zuordnen" submitClassName="btn" className="flex min-w-0 flex-1 flex-wrap items-end gap-3">
                    <label className="flex min-w-0 flex-1 basis-60 flex-col gap-1 text-xs text-muted">
                      Aufgabe in dieser Notiz
                      <select name="taskId" className="input min-w-0 text-ink" required defaultValue="">
                        <option value="" disabled>
                          Aufgabe wählen …
                        </option>
                        {tasks.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.done ? "✓ " : ""}
                            {t.text}
                          </option>
                        ))}
                      </select>
                    </label>
                  </ActionForm>
                )}
                {g.places.length > 0 && (
                  <ActionForm action={deletePlaceLinksAction.bind(null, note.id, g.taskText)} submitLabel="Löschen" submitClassName="btn-danger" confirm={`Verknüpfungen zu „${g.taskText}“ löschen?`}>
                    {null}
                  </ActionForm>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
