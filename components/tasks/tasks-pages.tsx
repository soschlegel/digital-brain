/**
 * Ansicht „Aufgaben“ (Projekt- und Topic-Ebene) und die Aufgabenliste, die
 * auch die Übersicht nutzt. Aufgaben sind Zeilen `- [ ] …` in Notizen
 * (lib/tasks); abhaken ändert die Zeile in der Notiz.
 */
import Link from "next/link";

import type { ContentCtx } from "@/app/(app)/projekte/[projectSlug]/content";
import { createTaskAction } from "@/app/(app)/projekte/task-actions";
import { taskCalendarButtons } from "@/components/calendar/task-calendar";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { LockIcon, RemarkIcon } from "@/components/shell/icons";
import { contentBase } from "@/lib/content/links";
import { formatDateShort, parseIsoDate, zonedDate } from "@/lib/dates/zone";
import { listNoteTargets, targetValue } from "@/lib/overview/service";
import { calmDueLabel } from "@/lib/tasks/calm-due";
import { taskDisplayText } from "@/lib/tasks/display";
import { groupTasks, TASK_GROUP_LABEL, taskGroupOf } from "@/lib/tasks/groups";
import { countHiddenChecklistTasks, listTasks, listTaskTargetNotes, pageTasks, type TaskItem, type TaskSuggestion } from "@/lib/tasks/service";

import type { TaskLock } from "@/lib/tasks/collection";
import { TASK_STATUS, TASK_STATUS_LABEL } from "@/lib/tasks/collection-filter";
import { placeTaskHref, type PlaceTaskFilter } from "@/lib/tasks/place-filter";

import { Pager } from "@/components/ui/pager";
import { RowList } from "@/components/ui/rows";
import { SectionHeader } from "@/components/ui/section-header";

import { PublicTopicNoticeAt } from "@/components/shares/public-topic-notice-at";

import { DueSuggestion } from "./due-suggestion";
import { TaskQuickAdd } from "./quick-add";
import { Segmented } from "./segmented";
import { TaskCheckbox, TaskTextToggle } from "./task-checkbox";

/** Ereignisse, nach denen Aufgabenlisten neu laden (Aufgaben ändern sich nur mit ihrer Notiz). */
export const TASK_EVENTS = ["note.created", "note.updated", "note.moved", "note.deleted"] as const;

/** Warum eine Aufgabe nicht bearbeitbar ist, in Worten. */
export const LOCK_LABEL = { archived: "Archiviert – nur lesen", readonly: "Nur Leserecht" } as const;

/** Grund der Sperre für Listen eines Orts (die Sammelseite kennt ihn je Aufgabe aus lib/tasks/collection.ts). */
export function lockOf(canEdit: boolean, archived: boolean): TaskLock {
  return canEdit ? null : archived ? "archived" : "readonly";
}

export function dueLabel(t: Pick<TaskItem, "dueDate" | "dueTime">, now = new Date()): string | null {
  const d = t.dueDate ? parseIsoDate(t.dueDate) : null;
  if (!d) return null;
  return `${formatDateShort(d, zonedDate(now).y)}${t.dueTime ? ` ${t.dueTime}` : ""}`;
}

/** Vorgeschlagenes Datum wie eine Fälligkeit geschrieben („Fr, 1.1. 15:00“). */
export function suggestionLabel(s: Pick<TaskSuggestion, "date" | "time">, now = new Date()): string {
  return dueLabel({ dueDate: s.date, dueTime: s.time }, now) ?? s.date;
}

/**
 * Zeile einer Aufgabe in einer `RowList`, überall gleich: Checkbox, Text,
 * darunter in EINER Zeile Fälligkeit, Zuständige, Sperrgrund und Ort (Notiz
 * an der Zeile), rechts an fester Stelle Kalender und Detailansicht (mit
 * farbigem Zeichen, wenn es eine Anmerkung gibt). Auffällig ist nur der Text,
 * alles darunter gedämpft. Am Handy kompakt: Der Ort wird gekürzt statt
 * umzubrechen, die Detailansicht ist ein Symbol; die Ortszeile ist selbst
 * 44 px hoch (ihr Innenabstand ist der untere Rand der Zeile), so bleiben alle
 * Trefferflächen groß, ohne die Zeile zu strecken. Der Text zeigt die
 * markierte Fälligkeit nicht (lib/tasks/display.ts). Ein unmarkiertes Datum
 * steht als Vorschlag in einer eigenen Zeile darunter.
 */
export function TaskRow({
  t,
  canEdit,
  showPlace,
  now,
  extra,
  lock = lockOf(canEdit, false),
  undo = true,
  calm = false,
  boxPrefix = "aufgabe",
}: {
  t: TaskItem;
  canEdit: boolean;
  /** true = Topic vor dem Notiztitel (Projekt-Ebene), "full" = Projekt › Topic (Übersicht). */
  showPlace: boolean | "full";
  now: Date;
  /** Kalender-Knopf (taskCalendarButtons). */
  extra?: React.ReactNode;
  /** Grund der Sperre, sichtbar unter dem Text; ohne Angabe „Nur Leserecht“, wenn `canEdit` fehlt. */
  lock?: TaskLock;
  /** Nach dem Abhaken „Erledigt · Rückgängig“ zeigen (die Zeile verschwindet dann meist). */
  undo?: boolean;
  /** Ruhige Startansicht: Fälligkeit als „seit gestern“ statt rot „überfällig“. */
  calm?: boolean;
  /** Eigener Vorsatz der Kästchen-Id, wenn dieselbe Aufgabe zweimal auf der Seite stehen kann („Verknüpfte Aufgaben“). */
  boxPrefix?: string;
}) {
  const group = taskGroupOf(t, now);
  const due = calm ? calmDueLabel(t, now) : dueLabel(t, now);
  const alarm = !calm && group === "overdue";
  const lockText = lock ? LOCK_LABEL[lock] : null;
  const text = taskDisplayText(t);
  const boxId = `${boxPrefix}-box-${t.id}`;
  const noteLabel = t.checklist ? `${t.noteTitle} (Checkliste)` : t.noteTitle;
  const place =
    showPlace === "full"
      ? `${t.projectName}${t.topicName ? ` › ${t.topicName}` : ""} · ${noteLabel}`
      : showPlace
        ? `${t.topicName ? `${t.topicName} · ` : ""}${noteLabel}`
        : noteLabel;
  return (
    <li
      className="flex min-w-0 flex-wrap items-start gap-2 px-4 pt-3 sm:pb-3"
      data-testid="task-item"
      data-task-id={t.id}
      data-group={group}
      data-locked={lock ?? undefined}
    >
      <TaskCheckbox
        taskId={t.id}
        checked={t.done}
        disabled={!canEdit}
        label={`Erledigt: ${t.text}`}
        title={lockText ?? undefined}
        inputId={boxId}
        undo={undo ? text : undefined}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 sm:gap-1">
        <TaskTextToggle
          htmlFor={boxId}
          href={t.detailHref}
          disabled={!canEdit}
          className={`[overflow-wrap:anywhere] ${t.done ? "text-muted line-through" : ""}`}
        >
          <span data-testid="task-text" title={text !== t.text ? t.text : undefined}>
            {text}
          </span>
        </TaskTextToggle>
        {t.suggestion && <DueSuggestion taskId={t.id} date={t.suggestion.date} label={suggestionLabel(t.suggestion, now)} canEdit={canEdit} />}
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted">
          <div className="flex min-w-0 flex-1 items-center gap-x-2 gap-y-1 sm:flex-wrap sm:gap-x-3">
            {due && (
              <span className={`shrink-0 ${alarm ? "font-semibold text-danger" : ""}`} data-testid="task-due">
                {alarm ? "überfällig · " : ""}
                {due}
              </span>
            )}
            {t.assignees.length > 0 && (
              <span className="max-sm:max-w-[40%] max-sm:truncate" data-testid="task-assignees">
                @ {t.assignees.map((a) => a.name).join(", ")}
              </span>
            )}
            {lockText && (
              <span className="inline-flex shrink-0 items-center gap-1" data-testid="task-lock" title={lockText}>
                <LockIcon />
                <span className="max-sm:sr-only">{lockText}</span>
              </span>
            )}
            {/* Schmal: gekürzt in derselben Zeile, 44 px hoch — der Innenabstand ersetzt den unteren Rand der Zeile. */}
            <Link
              href={t.href}
              className="min-w-0 hover:text-ink hover:underline focus-visible:underline max-sm:flex-1 max-sm:truncate max-sm:py-3.5"
              data-testid="task-note-link"
            >
              {place}
            </Link>
          </div>
          <div className="flex shrink-0 items-center gap-2 max-sm:-mr-3 max-sm:gap-0 sm:-my-1">
            {extra}
            {/* Weg in die Detailansicht; am Handy als Symbol, weil ein Tipp auf den Text dort abhakt. Feste Breite: Kalender und Zeichen stehen in jeder Zeile in derselben Spalte. */}
            <Link
              href={t.detailHref}
              className="inline-flex shrink-0 items-center gap-1.5 hover:text-ink hover:underline focus-visible:underline max-sm:h-11 max-sm:w-11 max-sm:justify-center sm:h-7 sm:w-[5.75rem]"
              title={t.hasRemark ? "Aufgabe öffnen – mit Anmerkung" : "Aufgabe öffnen"}
              aria-label={`${t.hasRemark ? "Anmerkung" : "Details"} zur Aufgabe: ${text}`}
              data-testid="task-detail-link"
              data-remark={t.hasRemark ? "1" : undefined}
            >
              <RemarkIcon size={18} className={`shrink-0 ${t.hasRemark ? "text-accent-700" : ""}`} />
              <span className="max-sm:hidden">{t.hasRemark ? "Anmerkung" : "Details"}</span>
            </Link>
          </div>
        </div>
      </div>
    </li>
  );
}

/** Zahl hinter einer Gruppe. Bei mehreren Seiten zählt sie nur die gezeigte — das steht dann dabei. */
export function groupCountText(n: number, pages: number): string {
  return pages > 1 ? `${n} auf dieser Seite` : String(n);
}

export async function editablePlaceSet(ctx: Pick<ContentCtx, "actor">): Promise<Set<string>> {
  return new Set((await listNoteTargets(ctx.actor)).map((t) => t.value));
}

export async function TasksListPage({ ctx, filter }: { ctx: ContentCtx; filter: PlaceTaskFilter }) {
  const { status, mine, checklists: showChecklists } = filter;
  const place = { projectId: ctx.project.id, topicId: ctx.topic?.id ?? null };
  // Projekt-Ebene: auch alle sichtbaren Topics (beschriftet); Topic-Ebene: nur dieses.
  // Checklisten wie auf der Sammelseite ausgeblendet, mit Zahl und „Einblenden“.
  const query = { projectId: ctx.project.id, ...(ctx.topic ? { topicId: ctx.topic.id } : {}), status, mine };
  const [listed, checklistHidden] = await Promise.all([
    pageTasks(ctx.actor, { ...query, includeChecklists: showChecklists }, filter.page),
    showChecklists ? Promise.resolve(0) : countHiddenChecklistTasks(ctx.actor, query),
  ]);
  const items = listed.items;
  const editable = await editablePlaceSet(ctx);
  const calendar = await taskCalendarButtons(ctx.actor, items);
  const targets = ctx.canEdit ? await listTaskTargetNotes(ctx.actor, place) : { notes: [], total: 0 };
  const now = new Date();
  const groups = groupTasks(items, now);
  const archived = ctx.project.archivedAt !== null || (ctx.topic?.archivedAt ?? null) !== null;
  // Leer und ungefiltert: Die Filter bleiben nur, wenn es unter „Erledigt“ etwas zu sehen gibt.
  const filterable = items.length > 0 || status !== "open" || mine || (await listTasks(ctx.actor, { ...query, status: "done", includeChecklists: showChecklists, limit: 1 })).length > 0;
  const href = (change: Partial<PlaceTaskFilter>) => placeTaskHref(`${contentBase(ctx.place)}/aufgaben`, filter, change);
  return (
    <section className="flex min-w-0 flex-col gap-4">
      <SectionHeader
        title="Aufgaben"
        help="aufgaben"
        create={
          ctx.canEdit
            ? {
                label: "+ Aufgabe",
                testId: "new-task",
                defaultOpen: items.length === 0 && !mine && status !== "done",
                form: (
                  <div className="flex flex-col gap-3">
                    <PublicTopicNoticeAt topicId={place.topicId} />
                    <TaskQuickAdd action={createTaskAction.bind(null, place)} notes={targets.notes} notesTotal={targets.total} />
                  </div>
                ),
              }
            : undefined
        }
      >
      {filterable && (
      <div className="flex flex-wrap items-center gap-2" data-testid="task-filter">
        <Segmented label="Status" testId="filter-status" options={TASK_STATUS.map((s) => ({ label: TASK_STATUS_LABEL[s], href: href({ status: s }), current: status === s }))} />
        <Segmented
          label="Zuständig"
          testId="filter-who"
          options={[
            { label: "Alle", href: href({ mine: false }), current: !mine },
            { label: "Meine", href: href({ mine: true }), current: mine },
          ]}
        />
      </div>
      )}
      </SectionHeader>
      {(checklistHidden > 0 || showChecklists) && (
        <p className="text-sm text-muted" data-testid="tasks-checklists">
          {showChecklists
            ? "Mit Einträgen aus Checklisten. "
            : `${checklistHidden === 1 ? "1 Eintrag aus Checklisten" : `${checklistHidden} Einträge aus Checklisten`} ausgeblendet. `}
          <Link href={href({ checklists: !showChecklists })} className="link inline-flex min-h-11 items-center sm:min-h-0" data-testid="tasks-checklists-toggle">
            {showChecklists ? "Checklisten ausblenden" : "Einblenden"}
          </Link>
        </p>
      )}
      {items.length === 0 ? (
        <p className="muted" data-testid="tasks-empty">
          {status === "done" ? "Keine erledigten Aufgaben." : mine ? "Keine Aufgaben für dich." : "Keine offenen Aufgaben."} Aufgaben sind Zeilen wie <code>- [ ] Milch kaufen</code> in einer Notiz
          {ctx.canEdit ? " — oder oben schnell eine anlegen." : "."}
        </p>
      ) : (
        groups.map((g) => (
          <section key={g.key} className="flex min-w-0 flex-col gap-2" data-testid={`task-group-${g.key}`}>
            <h3 className={`section-label ${g.key === "overdue" ? "!text-danger" : ""}`}>
              {TASK_GROUP_LABEL[g.key]} <span className="font-normal normal-case tracking-normal">({groupCountText(g.items.length, listed.pages)})</span>
            </h3>
            <RowList testId="task-list">
              {g.items.map((t) => {
                const canEdit = editable.has(targetValue(t.projectId, t.topicId));
                return <TaskRow key={t.id} t={t} now={now} canEdit={canEdit} lock={lockOf(canEdit, archived)} showPlace={!ctx.topic} extra={calendar(t)} />;
              })}
            </RowList>
          </section>
        ))
      )}
      <Pager page={listed} href={(page) => href({ page })} />
      <LiveRefresh types={[...TASK_EVENTS]} projectId={ctx.project.id} {...(ctx.topic ? { topicId: ctx.topic.id } : {})} />
    </section>
  );
}
