/**
 * Ansicht „Aufgaben“ (Projekt- und Topic-Ebene) und die Aufgabenliste, die
 * auch die Übersicht nutzt. Aufgaben sind Zeilen `- [ ] …` in Notizen
 * (lib/tasks); abhaken ändert die Zeile in der Notiz.
 */
import Link from "next/link";

import type { ContentCtx } from "@/app/(app)/projekte/[projectSlug]/content";
import { createTaskAction } from "@/app/(app)/projekte/task-actions";
import { taskCalendarButtons } from "@/components/calendar/task-calendar";
import { HelpLink } from "@/components/HelpLink";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { LockIcon, RemarkIcon } from "@/components/shell/icons";
import { contentBase } from "@/lib/content/links";
import { formatDateShort, parseIsoDate, zonedDate } from "@/lib/dates/zone";
import { listNoteTargets, targetValue } from "@/lib/overview/service";
import { calmDueLabel } from "@/lib/tasks/calm-due";
import { taskDisplayText } from "@/lib/tasks/display";
import { groupTasks, TASK_GROUP_LABEL, taskGroupOf } from "@/lib/tasks/groups";
import { countHiddenChecklistTasks, listTasks, listTaskTargetNotes, type TaskItem } from "@/lib/tasks/service";

import { CreateDisclosure } from "@/components/create-disclosure";

import { TaskQuickAdd } from "./quick-add";
import { TaskCheckbox, TaskTextToggle } from "./task-checkbox";

/** Ereignisse, nach denen Aufgabenlisten neu laden (Aufgaben ändern sich nur mit ihrer Notiz). */
export const TASK_EVENTS = ["note.created", "note.updated", "note.moved", "note.deleted"] as const;

/** Warum eine Aufgabe nicht bearbeitbar ist, in Worten. */
export const LOCK_LABEL = { archived: "Archiviert – nur lesen", readonly: "Nur Leserecht" } as const;

export function dueLabel(t: Pick<TaskItem, "dueDate" | "dueTime">, now = new Date()): string | null {
  const d = t.dueDate ? parseIsoDate(t.dueDate) : null;
  if (!d) return null;
  return `${formatDateShort(d, zonedDate(now).y)}${t.dueTime ? ` ${t.dueTime}` : ""}`;
}

/**
 * Zeile einer Aufgabe: Checkbox, Text, darunter in EINER Zeile Fälligkeit,
 * Zuständige, Ort (Notiz an der Zeile), Detailansicht (mit Zeichen, wenn es eine Anmerkung gibt), ggf. Kalender. Am Handy kompakt:
 * Der Ort wird gekürzt statt umzubrechen, „In den Kalender“ ist ein Symbol;
 * die Ortszeile ist selbst 44 px hoch (ihr Innenabstand ist der untere Rand
 * der Zeile), so bleiben alle Trefferflächen groß, ohne die Zeile zu strecken. Der Text zeigt die erkannte Zeitangabe nicht (lib/tasks/display.ts).
 */
export function TaskRow({
  t,
  canEdit,
  showPlace,
  now,
  extra,
  flat = false,
  lock = null,
  undo = true,
  calm = false,
}: {
  t: TaskItem;
  canEdit: boolean;
  /** true = Topic vor dem Notiztitel (Projekt-Ebene), "full" = Projekt › Topic (Übersicht). */
  showPlace: boolean | "full";
  now: Date;
  extra?: React.ReactNode;
  /** Als Zeile einer Liste mit Trennlinien (RowList) statt als eigene Karte. */
  flat?: boolean;
  /** Grund der Sperre, sichtbar neben dem Text (Sammelseite). */
  lock?: "archived" | "readonly" | null;
  /** Nach dem Abhaken „Erledigt · Rückgängig“ zeigen (die Zeile verschwindet dann meist). */
  undo?: boolean;
  /** Ruhige Startansicht: Fälligkeit als „seit gestern“ statt rot „überfällig“. */
  calm?: boolean;
}) {
  const group = taskGroupOf(t, now);
  const due = calm ? calmDueLabel(t, now) : dueLabel(t, now);
  const alarm = !calm && group === "overdue";
  const lockText = lock ? LOCK_LABEL[lock] : null;
  const text = taskDisplayText(t);
  const boxId = `aufgabe-box-${t.id}`;
  const noteLabel = t.checklist ? `${t.noteTitle} (Checkliste)` : t.noteTitle;
  const place =
    showPlace === "full"
      ? `${t.projectName}${t.topicName ? ` › ${t.topicName}` : ""} · ${noteLabel}`
      : showPlace
        ? `${t.topicName ? `${t.topicName} · ` : ""}${noteLabel}`
        : noteLabel;
  return (
    <li
      className={`flex min-w-0 items-start gap-2 px-4 pt-3 sm:pb-3 ${flat ? "" : "rounded-lg border border-line bg-surface"}`}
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
        <span className="flex min-w-0 items-center gap-x-3 gap-y-1 text-xs text-muted max-sm:gap-x-2 sm:flex-wrap">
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
            className="link min-w-0 max-sm:flex-1 max-sm:truncate max-sm:py-3.5"
            data-testid="task-note-link"
          >
            {place}
          </Link>
          {/* Weg in die Detailansicht; am Handy als Symbol, weil ein Tipp auf den Text dort abhakt. */}
          <Link
            href={t.detailHref}
            className={`link inline-flex shrink-0 items-center gap-1 max-sm:h-11 max-sm:w-11 max-sm:justify-center ${t.hasRemark ? "" : "max-sm:text-muted"}`}
            title={t.hasRemark ? "Aufgabe öffnen – mit Anmerkung" : "Aufgabe öffnen"}
            aria-label={`${t.hasRemark ? "Anmerkung" : "Details"} zur Aufgabe: ${text}`}
            data-testid="task-detail-link"
            data-remark={t.hasRemark ? "1" : undefined}
          >
            <RemarkIcon size={t.hasRemark ? 18 : 16} className={t.hasRemark ? "" : "sm:hidden"} />
            <span className="max-sm:hidden">{t.hasRemark ? "Anmerkung" : "Details"}</span>
          </Link>
          {extra}
        </span>
      </div>
    </li>
  );
}

export async function editablePlaceSet(ctx: Pick<ContentCtx, "actor">): Promise<Set<string>> {
  return new Set((await listNoteTargets(ctx.actor)).map((t) => t.value));
}

export async function TasksListPage({
  ctx,
  mine,
  showDone,
  showChecklists = false,
}: {
  ctx: ContentCtx;
  mine: boolean;
  showDone: boolean;
  /** Auch Kästchen aus Notizen, die als Checkliste geführt werden (`?checklisten=1`). */
  showChecklists?: boolean;
}) {
  const place = { projectId: ctx.project.id, topicId: ctx.topic?.id ?? null };
  // Projekt-Ebene: auch alle sichtbaren Topics (beschriftet); Topic-Ebene: nur dieses.
  // Checklisten wie auf der Sammelseite ausgeblendet, mit Zahl und „Einblenden“.
  const filter = { projectId: ctx.project.id, ...(ctx.topic ? { topicId: ctx.topic.id } : {}), status: showDone ? ("all" as const) : ("open" as const), mine };
  const [items, checklistHidden] = await Promise.all([
    listTasks(ctx.actor, { ...filter, includeChecklists: showChecklists }),
    showChecklists ? Promise.resolve(0) : countHiddenChecklistTasks(ctx.actor, filter),
  ]);
  const editable = await editablePlaceSet(ctx);
  const calendar = await taskCalendarButtons(ctx.actor, items);
  const notes = ctx.canEdit ? await listTaskTargetNotes(ctx.actor, place) : [];
  const now = new Date();
  const groups = groupTasks(items, now);
  const base = `${contentBase(ctx.place)}/aufgaben`;
  const href = (m: boolean, d: boolean, c = showChecklists) => {
    const q = new URLSearchParams();
    if (m) q.set("wer", "meine");
    if (d) q.set("erledigt", "1");
    if (c) q.set("checklisten", "1");
    const s = q.toString();
    return s ? `${base}?${s}` : base;
  };
  return (
    <section className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Aufgaben</h2>
        <HelpLink to="aufgaben" />
      </div>
      {ctx.canEdit && (
        <CreateDisclosure label="+ Aufgabe" defaultOpen={items.length === 0 && !mine} testId="new-task" panelClassName="mt-3">
          <TaskQuickAdd action={createTaskAction.bind(null, place)} notes={notes} />
        </CreateDisclosure>
      )}
      <nav aria-label="Aufgaben filtern" className="flex flex-wrap items-center gap-2 text-sm" data-testid="task-filter">
        <Link href={href(false, showDone)} aria-current={!mine ? "page" : undefined} className="btn aria-[current=page]:border-accent-600 aria-[current=page]:text-accent-700">
          Alle
        </Link>
        <Link href={href(true, showDone)} aria-current={mine ? "page" : undefined} className="btn aria-[current=page]:border-accent-600 aria-[current=page]:text-accent-700">
          Meine
        </Link>
        <Link href={href(mine, !showDone)} className="link ml-auto inline-flex min-h-11 items-center sm:min-h-0">
          {showDone ? "Erledigte ausblenden" : "Erledigte zeigen"}
        </Link>
      </nav>
      {(checklistHidden > 0 || showChecklists) && (
        <p className="text-sm text-muted" data-testid="tasks-checklists">
          {showChecklists
            ? "Mit Einträgen aus Checklisten. "
            : `${checklistHidden === 1 ? "1 Eintrag aus Checklisten" : `${checklistHidden} Einträge aus Checklisten`} ausgeblendet. `}
          <Link href={href(mine, showDone, !showChecklists)} className="link inline-flex min-h-11 items-center sm:min-h-0" data-testid="tasks-checklists-toggle">
            {showChecklists ? "Checklisten ausblenden" : "Einblenden"}
          </Link>
        </p>
      )}
      {items.length === 0 ? (
        <p className="muted" data-testid="tasks-empty">
          {mine ? "Keine Aufgaben für dich." : "Keine offenen Aufgaben."} Aufgaben sind Zeilen wie <code>- [ ] Milch kaufen</code> in einer Notiz
          {ctx.canEdit ? " — oder oben schnell eine anlegen." : "."}
        </p>
      ) : (
        groups.map((g) => (
          <section key={g.key} className="flex min-w-0 flex-col gap-2" data-testid={`task-group-${g.key}`}>
            <h3 className={`text-sm font-semibold ${g.key === "overdue" ? "text-danger" : "text-muted"}`}>
              {TASK_GROUP_LABEL[g.key]} <span className="font-normal">({g.items.length})</span>
            </h3>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(20rem,100%),1fr))] gap-3" data-testid="task-list">
              {g.items.map((t) => (
                <TaskRow key={t.id} t={t} now={now} canEdit={editable.has(targetValue(t.projectId, t.topicId))} showPlace={!ctx.topic} extra={calendar(t)} />
              ))}
            </ul>
          </section>
        ))
      )}
      <LiveRefresh types={[...TASK_EVENTS]} projectId={ctx.project.id} {...(ctx.topic ? { topicId: ctx.topic.id } : {})} />
    </section>
  );
}
