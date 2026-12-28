/**
 * Ruhige Startansicht auf „/“ (docs/komponenten/uebersicht.md#ruhige-startansicht):
 * oben das Eingabefeld, darunter „Heute“ mit höchstens drei Dingen, ein
 * Fundstück und ein dezenter Link zur ganzen Übersicht. Bewusst ohne
 * Zahlen, ohne Rot, ohne „überfällig“ und ohne weitere Listen — Wunsch einer
 * Anwenderin, die sich von Zählern gestresst fühlt.
 */
import Link from "next/link";

import { HelpLink } from "@/components/HelpLink";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { ResurfaceRow } from "@/components/resurface/resurface-section";
import { KindIcon } from "@/components/shell/kind-icon";
import { ProjectTile } from "@/components/shell/project-color";
import { TASK_EVENTS, TaskRow } from "@/components/tasks/tasks-pages";
import { RowIcon, RowList } from "@/components/ui/rows";
import { BOOKMARK_EVENTS } from "@/lib/bookmarks/events";
import type { CalmEntry, CalmMore, FindItem } from "@/lib/overview/calm";
import { targetValue } from "@/lib/overview/service";
import { DEFAULT_TASK_FILTER, taskFilterHref } from "@/lib/tasks/collection-filter";
import { FULL_OVERVIEW_HREF } from "@/lib/preferences/start-view";

import { QuickNoteBox } from "./quick-note-box";
import type { QuickNoteProps } from "./quick-note-props";

function Find({ find, shift }: { find: FindItem | null; shift: number }) {
  return (
    <section className="flex min-w-0 scroll-mt-20 flex-col gap-2.5" id="fundstueck" data-testid="calm-find">
      <h2 className="section-label">Fundstück</h2>
      {find ? (
        <>
          <article className="flex min-w-0 gap-3.5 rounded-xl border border-line bg-surface p-4 dark:border-transparent" data-testid="calm-find-item" data-id={find.id}>
            <span role="img" aria-label={find.type === "NOTE" ? "Notiz" : "Link"} title={find.type === "NOTE" ? "Notiz" : "Link"}>
              <RowIcon>
                <KindIcon kind={find.type} />
              </RowIcon>
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <Link href={find.href} className="line-clamp-2 text-[0.9375rem] font-medium text-ink [overflow-wrap:anywhere] hover:underline" data-testid="calm-find-title">
                {find.title}
              </Link>
              <span className="flex min-w-0 items-center gap-1.5 text-[0.8125rem] text-muted">
                <ProjectTile color={find.projectColor} size="dot" />
                <span className="min-w-0 truncate" title={`${find.projectName}${find.topicName ? ` › ${find.topicName}` : ""}`}>
                  {find.projectName}
                  {find.topicName ? ` › ${find.topicName}` : ""}
                </span>
              </span>
              {find.excerpt && <p className="line-clamp-3 text-sm text-muted [overflow-wrap:anywhere]">{find.excerpt}</p>}
            </div>
          </article>
          <Link href={`/?fund=${shift + 1}#fundstueck`} scroll={false} className="link inline-flex min-h-11 items-center self-start text-sm sm:min-h-0" data-testid="calm-find-next">
            Anderes zeigen
          </Link>
        </>
      ) : (
        <p className="text-sm text-muted">Hier erscheint jeden Tag eine ältere Notiz oder ein Link von dir.</p>
      )}
    </section>
  );
}

export function CalmOverview({
  entries,
  more,
  suggested,
  find,
  shift,
  quick,
  similar,
  now,
  dateLabel,
  welcome,
}: {
  entries: CalmEntry[];
  more: CalmMore;
  /** Es gibt Aufgaben mit einem Datum bis heute, dem das `@` fehlt. */
  suggested: boolean;
  find: FindItem | null;
  shift: number;
  quick: QuickNoteProps;
  similar: boolean;
  now: Date;
  dateLabel: string;
  /** Ohne sichtbares Projekt: Einstieg „Erstes Projekt anlegen“ statt Eingabe, Heute und Fundstück. */
  welcome: React.ReactNode;
}) {
  const editable = new Set(quick.targets.map((t) => t.value));
  return (
    <div className="flex w-full max-w-2xl flex-col gap-7" data-testid="calm-overview">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h1 className="text-2xl font-semibold sm:text-[1.625rem]">Heute</h1>
        <span className="flex items-center gap-3 text-[0.8125rem] text-muted">
          <span>{dateLabel}</span>
          <HelpLink to="ruhigeStartansicht" />
        </span>
      </div>

      {welcome ?? (
        <>
          <section className="card flex flex-col gap-3 max-sm:border-0 max-sm:bg-transparent max-sm:p-0" id="schnellnotiz">
            <h2 className="sr-only">{quick.capture.state === "ok" ? "Schnelleingang" : "Schnellnotiz"}</h2>
            <QuickNoteBox q={quick} similar={similar} />
          </section>

          {/* Anker „heute“: Der Menüpunkt „Heute“ springt hierher (wie auf der vollen Übersicht). */}
          <section className="flex min-w-0 scroll-mt-20 flex-col gap-2.5" id="heute" data-testid="calm-today">
            <h2 className="section-label">Heute</h2>
            {entries.length === 0 ? (
              <p className="text-[0.9375rem] text-muted" data-testid="calm-today-empty">
                Heute steht nichts an.
              </p>
            ) : (
              // Das Menü „Später“ darf über die Liste hinausragen.
              <RowList clip={false} testId="calm-today-list">
                {entries.map((e) =>
                  e.kind === "task" ? (
                    <TaskRow key={`t:${e.task.id}`} t={e.task} now={now} canEdit={editable.has(targetValue(e.task.projectId, e.task.topicId))} showPlace="full" calm />
                  ) : (
                    <ResurfaceRow key={`r:${e.item.type}:${e.item.id}`} it={e.item} now={now} calm />
                  ),
                )}
              </RowList>
            )}
            {more && (
              <Link href={`${FULL_OVERVIEW_HREF}#${more}`} className="link inline-flex min-h-11 items-center self-start text-sm sm:min-h-0" data-testid="calm-today-more">
                Mehr ansehen
              </Link>
            )}
            {suggested && (
              <Link href={taskFilterHref(DEFAULT_TASK_FILTER, { suggestions: true })} className="inline-flex min-h-11 items-center self-start text-sm text-muted underline-offset-4 hover:text-ink hover:underline sm:min-h-0" data-testid="calm-suggested">
                Erkannte Daten in Aufgaben ansehen
              </Link>
            )}
          </section>

          <Find find={find} shift={shift} />
        </>
      )}

      <p>
        <Link href={FULL_OVERVIEW_HREF} className="inline-flex min-h-11 items-center text-sm text-muted underline-offset-4 hover:text-ink hover:underline sm:min-h-0" data-testid="calm-full-overview">
          Ganze Übersicht
        </Link>
      </p>
      {/* Aufgaben stehen in Notizen; neue oder geänderte → neu laden. */}
      <LiveRefresh types={[...TASK_EVENTS, ...BOOKMARK_EVENTS]} delayMs={800} />
    </div>
  );
}
