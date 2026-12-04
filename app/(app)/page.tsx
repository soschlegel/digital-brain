import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";

import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { RoleTag } from "@/components/role-tag";
import { QuickNote } from "@/components/overview/quick-note";
import { InstallHint } from "@/components/pwa/install-hint";
import { RecentList } from "@/components/overview/recent-list";
import { ProjectFields } from "@/components/project-fields";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { listVisibleProjects } from "@/lib/access";
import { requirePageActor } from "@/lib/auth/session";
import { BOOKMARK_EVENTS } from "@/lib/bookmarks/events";
import { getDropUsage } from "@/lib/drops/service";
import { listNoteTargets, listRecentChanges, QUICK_NOTE_TARGET_COOKIE, targetValue } from "@/lib/overview/service";
import { taskCalendarButtons } from "@/components/calendar/task-calendar";
import { TaskRow } from "@/components/tasks/tasks-pages";
import { TodaySummary } from "@/components/reminders/today-summary";
import { todayOverview } from "@/lib/reminders/today";
import { listOverviewTasks } from "@/lib/tasks/service";

import { quickNoteAction } from "./overview-actions";
import { createProjectAction } from "./projekte/actions";

export const metadata: Metadata = { title: "Übersicht" };

/** Wie viele Projektkacheln die Übersicht zeigt (alle unter „Projekte“). */
const MAX_TILES = 8;

/**
 * Startseite nach der Anmeldung: Suche, Schnellnotiz, zuletzt Geändertes
 * (nur Lesbares, gefiltert in lib/overview über lib/access), eigene
 * Projekte, offene Transfer-Einträge. Neue Nutzer ohne Projekt sehen
 * stattdessen den Einstieg „Erstes Projekt anlegen“.
 */
export default async function OverviewPage({ searchParams }: { searchParams: Promise<{ schnellnotiz?: string }> }) {
  const actor = await requirePageActor();
  const now = new Date();
  const [projects, recent, targets, drops, openTasks, today] = await Promise.all([
    listVisibleProjects(actor),
    listRecentChanges(actor, { limit: 15 }),
    listNoteTargets(actor),
    getDropUsage(actor),
    listOverviewTasks(actor, 8),
    todayOverview(actor, now),
  ]);
  const editable = new Set(targets.map((t) => t.value));
  // „Heute“ (überfällig + heute fällig) steht oben; die Liste darunter doppelt sie nicht.
  const todayIds = new Set([...today.overdue, ...today.today].map((t) => t.id));
  const otherTasks = openTasks.filter((t) => !todayIds.has(t.id));
  const calendar = await taskCalendarButtons(actor, [...today.overdue, ...today.today, ...otherTasks]);
  const remembered = (await cookies()).get(QUICK_NOTE_TARGET_COOKIE)?.value ?? "";
  const defaultTarget = targets.some((t) => t.value === remembered) ? remembered : (targets[0]?.value ?? "");
  // Verknüpfung „Schnellnotiz“ der installierten App (app/manifest.ts): Textfeld gleich im Fokus.
  const focusQuickNote = Boolean((await searchParams).schnellnotiz);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Übersicht</h1>
        <HelpLink to="uebersicht" />
      </div>

      <InstallHint />

      {/* Nur schmal: Breit steht das Suchfeld bereits in der Kopfzeile. */}
      <form action="/suche" method="get" role="search" className="flex gap-2 sm:hidden" data-testid="overview-search">
        <label htmlFor="overview-search-q" className="sr-only">
          Suchanfrage
        </label>
        <input
          id="overview-search-q"
          name="q"
          type="search"
          className="input py-2.5 text-base"
          placeholder="Alles durchsuchen — Frage oder Stichworte"
          maxLength={500}
          enterKeyHint="search"
        />
        <button type="submit" className="btn-primary px-4">
          Suchen
        </button>
      </form>

      {drops.count > 0 && (
        <p className="card flex flex-wrap items-center justify-between gap-2 text-sm" data-testid="overview-drops">
          <span>
            {drops.count === 1 ? "1 offener Transfer-Eintrag" : `${drops.count} offene Transfer-Einträge`} auf deinen Geräten.
          </span>
          <Link href="/transfer" className="link">
            Zum Transfer
          </Link>
        </p>
      )}

      {projects.length === 0 ? (
        <section className="card flex max-w-xl flex-col gap-3" data-testid="overview-empty">
          <h2 className="text-lg font-semibold">Willkommen!</h2>
          <p className="muted">
            Du hast noch kein Projekt. Projekte sammeln Notizen, Dateien, Grafiken und Repos — leg dein erstes an. Bist du zu einem Projekt
            eingeladen worden, erscheint es hier, sobald dich jemand als Mitglied einträgt.
          </p>
          <ActionForm action={createProjectAction} submitLabel="Erstes Projekt anlegen">
            <ProjectFields idPrefix="first-project" kind="Projekt" />
          </ActionForm>
        </section>
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-[1fr_22rem] 2xl:grid-cols-[1fr_28rem]">
            <section className="flex min-w-0 flex-col gap-3">
              <h2 className="text-lg font-semibold">Zuletzt geändert</h2>
              <RecentList items={recent} now={now} selfId={actor.userId} />
            </section>
            {/* Schmal zuerst: Schnell etwas festhalten ist am Handy der Hauptfall. */}
            <section className="card order-first flex flex-col gap-3 self-start lg:order-none" id="schnellnotiz">
              <h2 className="text-lg font-semibold">Schnellnotiz</h2>
              {targets.length === 0 ? (
                <p className="muted">Du hast nirgends Schreibrecht — Notizen lassen sich nur in Projekten mit Recht „Bearbeiten“ anlegen.</p>
              ) : (
                <QuickNote action={quickNoteAction} targets={targets.map((t) => ({ value: t.value, label: t.label }))} defaultTarget={defaultTarget} autoFocus={focusQuickNote} />
              )}
            </section>
          </div>

          <section className="flex min-w-0 flex-col gap-3" data-testid="overview-tasks">
            <TodaySummary today={today} now={now} editable={editable} calendar={calendar} />
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">{todayIds.size > 0 ? "Weitere offene Aufgaben" : "Offene Aufgaben"}</h2>
            </div>
            {openTasks.length === 0 ? (
              <p className="muted">Keine offenen Aufgaben. Eine Zeile wie „- [ ] Milch kaufen bis Freitag“ in einer Notiz wird zur Aufgabe.</p>
            ) : otherTasks.length === 0 ? (
              <p className="muted">Keine weiteren.</p>
            ) : (
              <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
                {otherTasks.map((t) => (
                  <TaskRow key={t.id} t={t} now={now} canEdit={editable.has(targetValue(t.projectId, t.topicId))} showPlace="full" extra={calendar(t)} />
                ))}
              </ul>
            )}
          </section>

          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">Projekte</h2>
              <Link href="/projekte" className="link text-sm">
                Alle Projekte{projects.length > MAX_TILES ? ` (${projects.length})` : ""}
              </Link>
            </div>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(14rem,100%),1fr))] gap-3" data-testid="overview-projects">
              {projects.slice(0, MAX_TILES).map((v) => (
                <li key={v.project.id}>
                  <Link href={`/projekte/${v.project.slug}`} className="card block h-full hover:border-accent-500">
                    <span className="font-medium">{v.project.name}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                      {v.topics.length} {v.topics.length === 1 ? "Topic" : "Topics"}
                      <RoleTag role={v.role} compact testId="project-card-role" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
      {/* Neue Inhalte an lesbaren Orten (Ereignisse nur mit Leserecht) → Liste neu laden. */}
      <LiveRefresh
        types={["note.created", "note.updated", "note.moved", "note.deleted", "file.created", "file.updated", "file.moved", "file.deleted", "diagram.created", "diagram.updated", "diagram.moved", "diagram.deleted", ...BOOKMARK_EVENTS, "git.pushed"]}
        delayMs={800}
      />
    </div>
  );
}
