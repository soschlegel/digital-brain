import type { Metadata } from "next";
import Link from "next/link";

import { taskCalendarButtons } from "@/components/calendar/task-calendar";
import { serverCodeRenderer } from "@/components/content/code-block-server";
import { Markdown } from "@/components/content/markdown";
import { orNotFound } from "@/components/content/not-found";
import { HelpLink } from "@/components/HelpLink";
import { formatDateTime } from "@/components/labels";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { LockIcon } from "@/components/shell/icons";
import { TaskPlaceLinks } from "@/components/tasks/place-links";
import { RemarkEditor, type PlaceLink } from "@/components/tasks/remark-editor";
import { TaskCheckbox } from "@/components/tasks/task-checkbox";
import { DueSuggestion } from "@/components/tasks/due-suggestion";
import { dueLabel, LOCK_LABEL, suggestionLabel, TASK_EVENTS } from "@/components/tasks/tasks-pages";
import { DETAIL_TITLE } from "@/components/ui/section-header";
import { listVisibleProjects, type Actor } from "@/lib/access";
import { requirePageActor } from "@/lib/auth/session";
import { contentBase } from "@/lib/content/links";
import { taskGroupOf } from "@/lib/tasks/groups";
import { getTaskDetail } from "@/lib/tasks/remarks";

export const metadata: Metadata = { title: "Aufgabe" };

const linkText = (s: string) => s.replace(/[\\[\]]/g, (c) => `\\${c}`);

/** Sichtbare Projekte und Topics als fertige Links — auch zu ihnen soll eine Anmerkung führen können. */
async function placeLinksOf(actor: Actor): Promise<PlaceLink[]> {
  return (await listVisibleProjects(actor)).flatMap(({ project, topics }) => [
    { label: project.name, markdown: `[${linkText(project.name)}](${contentBase({ projectSlug: project.slug })})` },
    ...topics.map((t) => ({
      label: `${project.name} › ${t.name}`,
      markdown: `[${linkText(`${project.name} › ${t.name}`)}](${contentBase({ projectSlug: project.slug, topicSlug: t.slug })})`,
    })),
  ]);
}

/**
 * Detailansicht einer Aufgabe mit ihrer Anmerkung und den verknüpften Projekten
 * (docs/komponenten/aufgaben.md#anmerkungen). Rechte: lib/tasks/remarks.ts
 * über lib/access; Unbekanntes und Unsichtbares → 404.
 */
export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePageActor();
  const { task, remark, canEdit, lock } = await orNotFound(getTaskDetail(actor, (await params).id));
  const [calendar, placeLinks] = await Promise.all([taskCalendarButtons(actor, [task], { text: true }), canEdit ? placeLinksOf(actor) : []]);
  const now = new Date();
  const due = dueLabel(task, now);
  const overdue = taskGroupOf(task, now) === "overdue";
  const boxId = "aufgabe-erledigt";
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <Link href="/aufgaben" className="link inline-flex min-h-11 items-center text-sm sm:min-h-0">
          ← Alle Aufgaben
        </Link>
        <HelpLink to="aufgabeAnmerkung" />
      </div>

      <div className="card flex min-w-0 flex-col gap-2" data-testid="task-detail">
        <div className="flex min-w-0 items-start gap-2">
          <span className="mt-1">
            <TaskCheckbox taskId={task.id} checked={task.done} disabled={!canEdit} label={`Erledigt: ${task.text}`} title={lock ? LOCK_LABEL[lock] : undefined} inputId={boxId} />
          </span>
          <h1 className={`${DETAIL_TITLE} min-w-0 [overflow-wrap:anywhere] ${task.done ? "text-muted line-through" : ""}`} data-testid="task-detail-text">
            {task.text}
          </h1>
        </div>
        {task.suggestion && <DueSuggestion taskId={task.id} date={task.suggestion.date} label={suggestionLabel(task.suggestion, now)} canEdit={canEdit} className="!text-sm" />}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
          {due && (
            <span className={overdue ? "font-semibold text-danger" : ""} data-testid="task-due">
              {overdue ? "überfällig · " : "fällig "}
              {due}
            </span>
          )}
          {task.assignees.length > 0 && <span data-testid="task-assignees">@ {task.assignees.map((a) => a.name).join(", ")}</span>}
          {lock && (
            <span className="inline-flex items-center gap-1" data-testid="task-lock">
              <LockIcon />
              {LOCK_LABEL[lock]}
            </span>
          )}
          <Link href={contentBase(task.place)} className="link inline-flex min-h-11 items-center sm:min-h-0">
            {task.projectName}
            {task.topicName ? ` › ${task.topicName}` : ""}
          </Link>
          <Link href={task.href} className="link inline-flex min-h-11 items-center sm:min-h-0" data-testid="task-note-link">
            In der Notiz „{task.noteTitle}“ zeigen
          </Link>
          {calendar(task)}
        </div>
      </div>

      <section aria-labelledby="anmerkung" className="card flex min-w-0 flex-col gap-3" data-testid="task-remark">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h2 id="anmerkung" className="text-lg font-semibold">
            Anmerkung
          </h2>
          {remark && (
            <p className="text-xs text-muted" data-testid="remark-meta">
              geändert {formatDateTime(remark.updatedAt)}
              {remark.updatedBy ? ` von ${remark.updatedBy.name ?? remark.updatedBy.email}` : ""}
            </p>
          )}
        </div>
        <RemarkEditor
          // Andere Aufgabe = anderer Zustand (Wechsel ohne Neuladen der Seite).
          key={task.id}
          taskId={task.id}
          noteId={task.noteId}
          place={{ projectId: task.projectId, topicId: task.topicId }}
          remark={remark && { id: remark.id, content: remark.content, version: remark.version }}
          canEdit={canEdit}
          placeLinks={placeLinks}
          live={<LiveRefresh types={[...TASK_EVENTS]} ids={[task.noteId]} />}
        >
          {remark ? (
            <Markdown underTitle diagrams headingIds renderCode={serverCodeRenderer}>
              {remark.content}
            </Markdown>
          ) : (
            <p className="muted" data-testid="remark-empty">
              {canEdit
                ? "Noch keine Anmerkung. Halte hier fest, was in der Aufgabenzeile keinen Platz hat: erst eine Idee, später Einzelheiten, Doku und Verweise auf Notizen, Dateien oder Projekte."
                : "Keine Anmerkung."}
            </p>
          )}
        </RemarkEditor>
      </section>

      <TaskPlaceLinks key={`ziele-${task.id}`} actor={actor} taskId={task.id} canEdit={canEdit} />
    </div>
  );
}
