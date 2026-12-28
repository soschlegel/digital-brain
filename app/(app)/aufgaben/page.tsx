import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";

import { createTaskAtAction } from "@/app/(app)/projekte/task-actions";
import { CreateDisclosure } from "@/components/create-disclosure";
import { taskCalendarButtons } from "@/components/calendar/task-calendar";
import { HelpLink } from "@/components/HelpLink";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { DueSuggestionBulk } from "@/components/tasks/due-suggestion";
import { FilterPanel, FilterSelect } from "@/components/tasks/filter-select";
import { TaskQuickAddAnywhere } from "@/components/tasks/quick-add";
import { Segmented } from "@/components/tasks/segmented";
import { groupCountText, TASK_EVENTS, TaskRow } from "@/components/tasks/tasks-pages";
import { Pager } from "@/components/ui/pager";
import { RowList } from "@/components/ui/rows";
import { requirePageActor } from "@/lib/auth/session";
import { listNoteTargets, QUICK_NOTE_TARGET_COOKIE, targetValue } from "@/lib/overview/service";
import { loadWritableChoices } from "@/lib/places/choices";
import { markPublicTargets } from "@/lib/places/picker";
import {
  activeFilterCount,
  DEFAULT_TASK_FILTER,
  hasNarrowingFilter,
  parseTaskFilter,
  TASK_DUE,
  TASK_DUE_LABEL,
  TASK_STATUS,
  TASK_STATUS_LABEL,
  taskFilterHref,
  type TaskCollectionFilter,
} from "@/lib/tasks/collection-filter";
import { listTaskCollection, type CollectionTask } from "@/lib/tasks/collection";
import { groupTasks, TASK_GROUP_LABEL } from "@/lib/tasks/groups";
import { pageRange } from "@/lib/pages";

export const metadata: Metadata = { title: "Aufgaben" };

type Group = { key: string; title: string; danger?: boolean; items: CollectionTask[] };

function groupsOf(items: CollectionTask[], filter: TaskCollectionFilter, now: Date, marks: Map<string, string | null>): Group[] {
  // Vorschläge haben keine Fälligkeit, nach der sich gruppieren ließe; sie stehen nach dem erkannten Tag.
  if (filter.suggestions && filter.group === "due") return items.length ? [{ key: "suggestions", title: "Vorschläge", items }] : [];
  if (filter.group === "due") {
    return groupTasks(items, now).map((g) => ({ key: g.key, title: TASK_GROUP_LABEL[g.key], danger: g.key === "overdue", items: g.items }));
  }
  // Nach Projekt: Reihenfolge kommt schon aus der Abfrage (Projektname, dann Fälligkeit).
  const out: Group[] = [];
  for (const t of items) {
    const last = out[out.length - 1];
    if (last?.key === t.projectId) last.items.push(t);
    else {
      const mark = marks.get(t.projectId);
      out.push({ key: t.projectId, title: `${t.projectName}${mark ? ` (${mark})` : ""}`, items: [t] });
    }
  }
  return out;
}

/**
 * Sammelseite „Aufgaben“ (docs/komponenten/aufgaben.md#sammelseite): alle
 * lesbaren Aufgaben über Projekte und Topics hinweg, Filter in der Adresse,
 * seitenweise. Rechte: lib/tasks/collection.ts über lib/access.
 */
export default async function TasksCollectionPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requirePageActor();
  const filter = parseTaskFilter(await searchParams);
  const now = new Date();
  const [data, targets, places] = await Promise.all([listTaskCollection(actor, filter, now), listNoteTargets(actor), loadWritableChoices(actor, "colon")]);
  const calendar = await taskCalendarButtons(actor, data.items);
  const marks = new Map(data.projects.map((p) => [p.id, p.archived ? "archiviert" : p.hidden ? "ausgeblendet" : null]));
  const groups = groupsOf(data.items, filter, now, marks);
  const shown = { ...filter, page: data.page };
  const chosen = data.projects.find((p) => p.slug === filter.project);
  // Vorauswahl des Orts: gefiltertes Projekt bzw. Topic (falls beschreibbar), sonst der zuletzt benutzte, sonst der erste.
  const chosenTopic = chosen?.topics.find((t) => t.slug === filter.topic);
  const filtered = chosen ? targetValue(chosen.id, chosenTopic?.id ?? null) : null;
  const remembered = (await cookies()).get(QUICK_NOTE_TARGET_COOKIE)?.value ?? "";
  const defaultTarget = [filtered, remembered].find((v) => v && targets.some((t) => t.value === v)) ?? targets[0]?.value ?? "";

  const projectOptions = [
    { value: "", label: "Alle Projekte", href: taskFilterHref(shown, { project: null }) },
    ...data.projects.map((p) => {
      const mark = marks.get(p.id);
      return { value: p.slug, label: `${p.name}${mark ? ` (${mark})` : ""}`, href: taskFilterHref(shown, { project: p.slug }) };
    }),
  ];
  const topicOptions = chosen?.topics.length
    ? [
        { value: "", label: "Ganzes Projekt", href: taskFilterHref(shown, { topic: null }) },
        ...chosen.topics.map((t) => ({ value: t.slug, label: t.name, href: taskFilterHref(shown, { topic: t.slug }) })),
      ]
    : null;
  const dueOptions = TASK_DUE.map((d) => ({ value: d, label: TASK_DUE_LABEL[d], href: taskFilterHref(shown, { due: d }) }));

  const { from, to } = pageRange(data);
  const summary =
    data.total === 0
      ? null
      : `${filter.suggestions ? (data.total === 1 ? "1 Vorschlag" : `${data.total} Vorschläge`) : data.total === 1 ? "1 Aufgabe" : `${data.total} Aufgaben`}${data.overdue > 0 ? ` · ${data.overdue} überfällig` : ""}${
          data.pages > 1 ? ` · ${from}–${to} angezeigt` : ""
        }`;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h1 className="text-2xl font-semibold sm:text-[1.625rem]">Aufgaben</h1>
        <HelpLink to="aufgabenSeite" />
      </div>

      <section aria-label="Filter" className="flex min-w-0 flex-col gap-3" data-testid="tasks-filter">
        <FilterPanel
          active={activeFilterCount(filter)}
          before={
            targets.length > 0 && (
              // Offen über die ganze Breite (der Knopf „Filter“ rutscht dann darunter).
              <CreateDisclosure label="+ Aufgabe" testId="new-task" className="open:basis-full" panelClassName="mt-3 max-w-xl">
                <TaskQuickAddAnywhere
                  action={createTaskAtAction}
                  targets={markPublicTargets(targets, places)}
                  places={places}
                  defaultTarget={defaultTarget}
                />
              </CreateDisclosure>
            )
          }
        >
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="Status"
            testId="filter-status"
            options={TASK_STATUS.map((s) => ({ label: TASK_STATUS_LABEL[s], href: taskFilterHref(shown, { status: s }), current: filter.status === s }))}
          />
          <Segmented
            label="Zuständig"
            testId="filter-who"
            options={[
              { label: "Alle", href: taskFilterHref(shown, { mine: false }), current: !filter.mine },
              { label: "Meine", href: taskFilterHref(shown, { mine: true }), current: filter.mine },
            ]}
          />
          <Segmented
            label="Gruppieren"
            testId="filter-group"
            options={[
              { label: "Nach Fälligkeit", href: taskFilterHref(shown, { group: "due" }), current: filter.group === "due" },
              { label: "Nach Projekt", href: taskFilterHref(shown, { group: "project" }), current: filter.group === "project" },
            ]}
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <FilterSelect id="filter-projekt" label="Projekt" value={chosen ? chosen.slug : ""} options={projectOptions} testId="filter-project" />
          {topicOptions && (
            <FilterSelect
              id="filter-topic"
              label="Topic"
              value={chosen?.topics.some((t) => t.slug === filter.topic) ? (filter.topic ?? "") : ""}
              options={topicOptions}
              testId="filter-topic"
            />
          )}
          <FilterSelect id="filter-faellig" label="Fälligkeit" value={filter.due} options={dueOptions} testId="filter-due" />
        </div>
        {!filter.project && (data.quietSkipped > 0 || filter.quiet) && (
          <p className="text-sm text-muted">
            {filter.quiet ? (
              <Link href={taskFilterHref(shown, { quiet: false })} className="link inline-flex min-h-11 items-center sm:min-h-0" data-testid="filter-quiet">
                Ausgeblendete und archivierte Projekte weglassen
              </Link>
            ) : (
              <>
                {data.quietSkipped === 1 ? "1 ausgeblendetes oder archiviertes Projekt" : `${data.quietSkipped} ausgeblendete oder archivierte Projekte`} nicht
                berücksichtigt.{" "}
                <Link href={taskFilterHref(shown, { quiet: true })} className="link inline-flex min-h-11 items-center sm:min-h-0" data-testid="filter-quiet">
                  Einbeziehen
                </Link>
              </>
            )}
          </p>
        )}
        </FilterPanel>
      </section>

      {data.unknownPlace && (
        <p className="rounded-lg border border-line bg-surface px-4 py-3 text-sm" role="status" data-testid="tasks-unknown-place">
          Das gewählte Projekt oder Topic gibt es nicht, oder du darfst es nicht sehen.{" "}
          <Link href={taskFilterHref(shown, { project: null })} className="link">
            Alle Projekte zeigen
          </Link>
        </p>
      )}

      {summary && (
        <p className="text-sm text-muted" data-testid="tasks-summary">
          {summary}
        </p>
      )}

      {(data.suggestionCount > 0 || filter.suggestions) && (
        // Wie der Hinweis auf Checklisten außerhalb der Filter: Eine Aufgabe, die nur fällig aussieht, soll niemand übersehen.
        <div className="flex max-w-2xl flex-col gap-2 rounded-lg border border-line bg-surface px-4 py-3 text-sm" data-testid="tasks-suggestions">
          <p>
            {filter.suggestions
              ? "Diese Aufgaben nennen ein Datum ohne @ und sind deshalb nicht fällig. Übernimmst du es, setzt die App das @ in die Notiz."
              : data.suggestionCount === 1
                ? "1 Aufgabe nennt ein Datum ohne @ und ist deshalb nicht fällig."
                : `${data.suggestionCount} Aufgaben nennen ein Datum ohne @ und sind deshalb nicht fällig.`}{" "}
            <Link
              href={taskFilterHref(shown, { suggestions: !filter.suggestions })}
              className="link inline-flex min-h-11 items-center sm:min-h-0"
              data-testid="tasks-suggestions-toggle"
            >
              {filter.suggestions ? "Alle Aufgaben zeigen" : `Vorschläge (${data.suggestionCount})`}
            </Link>{" "}
            <HelpLink to="aufgabeFaelligkeit" compact />
          </p>
          {filter.suggestions && (
            <DueSuggestionBulk items={data.items.flatMap((t) => (t.canEdit && t.suggestion ? [{ taskId: t.id, date: t.suggestion.date }] : []))} />
          )}
        </div>
      )}

      {(data.checklistHidden > 0 || filter.checklists) && (
        // Außerhalb der Filter: auch am Handy (Filter eingeklappt) sichtbar, was fehlt.
        <p className="text-sm text-muted" data-testid="tasks-checklists">
          {filter.checklists ? (
            <>
              Mit Einträgen aus Checklisten.{" "}
              <Link href={taskFilterHref(shown, { checklists: false })} className="link inline-flex min-h-11 items-center sm:min-h-0" data-testid="tasks-checklists-toggle">
                Checklisten ausblenden
              </Link>
            </>
          ) : (
            <>
              {data.checklistHidden === 1 ? "1 Eintrag aus Checklisten" : `${data.checklistHidden} Einträge aus Checklisten`} ausgeblendet.{" "}
              <Link href={taskFilterHref(shown, { checklists: true })} className="link inline-flex min-h-11 items-center sm:min-h-0" data-testid="tasks-checklists-toggle">
                Einblenden
              </Link>
            </>
          )}
        </p>
      )}

      {data.checklistCandidates.length > 0 && (
        <div className="max-w-2xl rounded-lg border border-line bg-surface px-4 py-3 text-sm" role="note" data-testid="tasks-checklist-hint">
          <p>
            <span className="font-medium">Packliste oder Sammlung?</span> Viele offene Kästchen ohne Datum stammen aus{" "}
            {data.checklistCandidates.map((c, i) => (
              <span key={c.noteId}>
                {i > 0 && (i === data.checklistCandidates.length - 1 ? " und " : ", ")}
                <Link href={c.href} className="link" data-testid="tasks-checklist-hint-note">
                  {c.title}
                </Link>{" "}
                ({c.open})
              </span>
            ))}
            . Sind das keine Aufgaben, sondern eine Checkliste, stell die Notiz unter <strong>Mehr → Checkliste</strong> um — die Kästchen bleiben dort
            abhakbar und stehen nicht mehr hier.
          </p>
        </div>
      )}

      {data.total === 0 ? (
        <div className="card flex max-w-xl flex-col gap-2" data-testid="tasks-empty">
          {filter.suggestions ? (
            <p className="font-medium">Keine Vorschläge offen.</p>
          ) : hasNarrowingFilter(filter) ? (
            <>
              <p className="font-medium">Keine Aufgaben passen zu diesen Filtern.</p>
              <p className="muted">
                <Link href={taskFilterHref(DEFAULT_TASK_FILTER, { group: filter.group })} className="link" data-testid="tasks-reset">
                  Filter zurücksetzen
                </Link>
              </p>
            </>
          ) : (
            <>
              <p className="font-medium">{filter.status === "open" ? "Keine offenen Aufgaben." : "Noch keine Aufgaben."}</p>
              <p className="muted">
                Leg oben mit <strong>+ Aufgabe</strong> eine an, oder schreib sie direkt in eine Notiz: Jede Zeile wie <code>- [ ] Milch kaufen bis @Freitag</code>{" "}
                wird zur Aufgabe, das Datum mit <code>@</code> zur Fälligkeit. Hier stehen dann alle Aufgaben aus allen Projekten und Topics, die du sehen darfst. Mit <code>@Name</code> in der Zeile wird
                jemand zuständig.
              </p>
            </>
          )}
        </div>
      ) : (
        groups.map((g) => (
          <section key={g.key} className="flex min-w-0 flex-col gap-2" data-testid={`tasks-group-${filter.group === "due" ? g.key : "project"}`}>
            {/* Projektnamen nicht in Versalien (Eigennamen bleiben lesbar). */}
            <h2 className={`section-label ${g.danger ? "!text-danger" : ""} ${filter.group === "project" ? "!text-[0.8125rem] normal-case tracking-normal" : ""}`}>
              {g.title} <span className="font-normal normal-case tracking-normal">({groupCountText(g.items.length, data.pages)})</span>
            </h2>
            <RowList testId="task-list">
              {g.items.map((t) => (
                <TaskRow
                  key={t.id}
                  t={t}
                  now={now}
                  canEdit={t.canEdit}
                  lock={t.lock}
                  // Nach Projekt steht das Projekt schon in der Überschrift.
                  showPlace={filter.group === "project" ? true : "full"}
                  extra={calendar(t)}
                />
              ))}
            </RowList>
          </section>
        ))
      )}

      <Pager page={data} href={(page) => taskFilterHref(shown, { page })} />

      {/* Aufgaben ändern sich nur mit ihrer Notiz; Ereignisse kommen nur von lesbaren Orten. */}
      <LiveRefresh types={[...TASK_EVENTS]} delayMs={800} />
    </div>
  );
}
