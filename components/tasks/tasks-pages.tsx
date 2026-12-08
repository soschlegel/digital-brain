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
import { LockIcon } from "@/components/shell/icons";
import { contentBase } from "@/lib/content/links";
import { formatDateShort, parseIsoDate, zonedDate } from "@/lib/dates/zone";
import { listNoteTargets, targetValue } from "@/lib/overview/service";
import { groupTasks, TASK_GROUP_LABEL, taskGroupOf } from "@/lib/tasks/groups";
import { listTasks, listTaskTargetNotes, type TaskItem } from "@/lib/tasks/service";

import { CreateDisclosure } from "@/components/create-disclosure";

import { TaskQuickAdd } from "./quick-add";
import { TaskCheckbox } from "./task-checkbox";

/** Ereignisse, nach denen Aufgabenlisten neu laden (Aufgaben ändern sich nur mit ihrer Notiz). */
export const TASK_EVENTS = ["note.created", "note.updated", "note.moved", "note.deleted"] as const;

export function dueLabel(t: Pick<TaskItem, "dueDate" | "dueTime">, now = new Date()): string | null {
  const d = t.dueDate ? parseIsoDate(t.dueDate) : null;
  if (!d) return null;
  return `${formatDateShort(d, zonedDate(now).y)}${t.dueTime ? ` ${t.dueTime}` : ""}`;
}

/** Zeile einer Aufgabe: Checkbox, Text, Fälligkeit, Zuständige, Notiz (an die Zeile). */
export function TaskRow({
  t,
  canEdit,
  showPlace,
  now,
  extra,
  flat = false,
  lock = null,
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
}) {
  const group = taskGroupOf(t, now);
  const due = dueLabel(t, now);
  const lockText = lock === "archived" ? "Archiviert – nur lesen" : lock === "readonly" ? "Nur Leserecht" : null;
  return (
    <li
      className={`flex min-w-0 items-start gap-2 px-4 py-3 ${flat ? "" : "rounded-lg border border-line bg-surface"}`}
      data-testid="task-item"
      data-task-id={t.id}
      data-group={group}
      data-locked={lock ?? undefined}
    >
      <TaskCheckbox taskId={t.id} checked={t.done} disabled={!canEdit} label={`Erledigt: ${t.text}`} title={lockText ?? undefined} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className={`[overflow-wrap:anywhere] ${t.done ? "text-muted line-through" : ""}`} data-testid="task-text">
          {t.text}
        </span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          {due && (
            <span className={group === "overdue" ? "font-semibold text-danger" : ""} data-testid="task-due">
              {group === "overdue" ? "überfällig · " : ""}
              {due}
            </span>
          )}
          {t.assignees.length > 0 && <span data-testid="task-assignees">@ {t.assignees.map((a) => a.name).join(", ")}</span>}
          {lockText && (
            <span className="inline-flex items-center gap-1" data-testid="task-lock">
              <LockIcon />
              {lockText}
            </span>
          )}
          <Link href={t.href} className="link inline-flex min-h-11 items-center sm:min-h-0" data-testid="task-note-link">
            {showPlace === "full"
              ? `${t.projectName}${t.topicName ? ` › ${t.topicName}` : ""} · ${t.noteTitle}`
              : showPlace
                ? `${t.topicName ? `${t.topicName} · ` : ""}${t.noteTitle}`
                : t.noteTitle}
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

export async function TasksListPage({ ctx, mine, showDone }: { ctx: ContentCtx; mine: boolean; showDone: boolean }) {
  const place = { projectId: ctx.project.id, topicId: ctx.topic?.id ?? null };
  // Projekt-Ebene: auch alle sichtbaren Topics (beschriftet); Topic-Ebene: nur dieses.
  const items = await listTasks(ctx.actor, { projectId: ctx.project.id, ...(ctx.topic ? { topicId: ctx.topic.id } : {}), status: showDone ? "all" : "open", mine });
  const editable = await editablePlaceSet(ctx);
  const calendar = await taskCalendarButtons(ctx.actor, items);
  const notes = ctx.canEdit ? await listTaskTargetNotes(ctx.actor, place) : [];
  const now = new Date();
  const groups = groupTasks(items, now);
  const base = `${contentBase(ctx.place)}/aufgaben`;
  const href = (m: boolean, d: boolean) => {
    const q = new URLSearchParams();
    if (m) q.set("wer", "meine");
    if (d) q.set("erledigt", "1");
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
