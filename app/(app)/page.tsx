import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";

import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { CalmOverview } from "@/components/overview/calm-overview";
import { QuickNoteBox } from "@/components/overview/quick-note-box";
import { loadQuickNoteProps } from "@/components/overview/quick-note-props";
import { InstallHint } from "@/components/pwa/install-hint";
import { RecentList } from "@/components/overview/recent-list";
import { ResurfaceSection } from "@/components/resurface/resurface-section";
import { ProjectFields } from "@/components/project-fields";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { listVisibleProjects, type Actor } from "@/lib/access";
import { getSessionActor, requirePageActor } from "@/lib/auth/session";
import { BOOKMARK_EVENTS } from "@/lib/bookmarks/events";
import { RowList, Section } from "@/components/ui/rows";
import { relativeTime } from "@/lib/dates/relative";
import { getDropUsage, latestDrop } from "@/lib/drops/service";
import { mailInboxNavState } from "@/lib/mail/account";
import { cachedPendingMail } from "@/lib/mail/inbox";
import { calmToday, FIND_SHIFT_MAX, pickFind } from "@/lib/overview/calm";
import { listRecentChanges, targetValue } from "@/lib/overview/service";
import { startPrefsOfRender } from "@/lib/preferences/service";
import { showCalm } from "@/lib/preferences/start-view";
import { taskCalendarButtons } from "@/components/calendar/task-calendar";
import { TaskRow } from "@/components/tasks/tasks-pages";
import { TodaySummary } from "@/components/reminders/today-summary";
import { hasSuggestedToday, todayOverview } from "@/lib/reminders/today";
import { listResurfacing } from "@/lib/resurface/service";
import { taskDisplayText } from "@/lib/tasks/display";
import { listOverviewTasks } from "@/lib/tasks/service";

import { createProjectAction } from "./projekte/actions";

/** Tab-Titel wie die Überschrift: „Heute“ in der ruhigen Ansicht, sonst „Übersicht“. Umleiten (nicht angemeldet) überlässt es der Seite. */
export async function generateMetadata({ searchParams }: { searchParams: Promise<OverviewSearch> }): Promise<Metadata> {
  const actor = await getSessionActor();
  const calm = actor !== null && showCalm((await startPrefsOfRender(actor.userId)).startView, (await searchParams).ansicht);
  return { title: calm ? "Heute" : "Übersicht" };
}

/** Zählweise der Kachel „Heute“ — dieselben zwei Zahlen wie der Abschnitt „Heute“ (nie deren Summe). */
function dueText(today: number, overdue: number): string {
  if (today === 0 && overdue === 0) return "Nichts fällig";
  return [today > 0 ? `${today} fällig` : null, overdue > 0 ? `${overdue} überfällig` : null].filter(Boolean).join(" · ");
}

/** Kachel oben auf der Übersicht (Entwurf: drei Kacheln, schmal kompakt). */
function Tile({ href, label, value, short, detail, testId }: { href: string; label: string; value: string; short: string; detail: string; testId: string }) {
  return (
    <Link
      href={href}
      className="flex min-w-0 flex-col gap-1 rounded-xl border border-line bg-surface p-3 text-ink hover:bg-surface-2/60 dark:border-transparent sm:gap-1.5 sm:p-4"
      data-testid={testId}
    >
      {/* Breit: Bezeichnung, Wert, Einzelheiten. Schmal: nur Zahl und Kurzwort. */}
      <span className="hidden text-xs text-muted sm:block">{label}</span>
      <span className="text-xl font-semibold sm:text-[1.375rem]">
        <span className="sm:hidden">{short.split(" ")[0]}</span>
        <span className="hidden sm:inline">{value}</span>
      </span>
      <span className="text-xs text-muted sm:hidden">{short.split(" ").slice(1).join(" ")}</span>
      <span className="hidden truncate text-[0.8125rem] text-muted sm:block">{detail}</span>
    </Link>
  );
}

/** Ohne sichtbares Projekt: Einstieg statt Liste und Schnellnotiz (beide Startansichten). */
function Welcome() {
  return (
    <section className="card flex max-w-xl flex-col gap-3" data-testid="overview-empty">
      <h2 className="text-lg font-semibold">Willkommen!</h2>
      <p className="muted">
        Du hast noch kein Projekt. Ein Projekt sammelt Notizen, Aufgaben, Dateien und Links zu einem Thema, zum Beispiel „Haushalt“ oder „Urlaub“. Leg dein erstes an. Bist du zu einem Projekt
        eingeladen worden, erscheint es hier, sobald dich jemand als Mitglied einträgt.
      </p>
      <ActionForm action={createProjectAction} submitLabel="Erstes Projekt anlegen">
        <ProjectFields idPrefix="first-project" kind="Projekt" />
      </ActionForm>
    </section>
  );
}

/** Zeilen unter „Zuletzt geändert“ — kurz, damit die Aufgaben darunter nicht verschwinden. */
const RECENT_SHOWN = 8;

const fundParam = z.coerce.number().int().min(0).max(FIND_SHIFT_MAX).catch(0);

type OverviewSearch = { schnellnotiz?: string; sprache?: string; ansicht?: string; fund?: string };

/**
 * Ruhige Startansicht (Einstellung „Ruhig“): lädt nur, was sie zeigt —
 * Schnelleingabe, höchstens drei fällige Dinge, ein Fundstück.
 */
async function CalmPage({ actor, sp, similar, now }: { actor: Actor; sp: OverviewSearch; similar: boolean; now: Date }) {
  const shift = fundParam.parse(sp.fund);
  const [projects, quick, today, suggested, find] = await Promise.all([
    listVisibleProjects(actor),
    loadQuickNoteProps(actor, sp),
    calmToday(actor, now),
    hasSuggestedToday(actor, now),
    // Ein Fehler beim Fundstück darf die Startseite nicht verhindern.
    pickFind(actor, { now, shift }).catch((err: unknown) => {
      console.error("[fundstueck]", err instanceof Error ? err.message : err);
      return null;
    }),
  ]);
  return (
    <CalmOverview
      entries={today.entries}
      more={today.more}
      suggested={suggested}
      find={find}
      shift={shift}
      quick={quick}
      similar={similar}
      now={now}
      dateLabel={DATE_LABEL.format(now)}
      welcome={projects.length === 0 ? <Welcome /> : null}
    />
  );
}

const DATE_LABEL = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Berlin" });

/**
 * Startseite nach der Anmeldung (docs/komponenten/uebersicht.md): Kacheln
 * (Heute, Posteingang falls verbunden, Transfer), „Heute“, zuletzt Geändertes (nur Lesbares, gefiltert in
 * lib/overview über lib/access), Schnellnotiz, weitere offene Aufgaben. Neue Nutzer ohne
 * Projekt sehen stattdessen den Einstieg „Erstes Projekt anlegen“. Mit der
 * persönlichen Startansicht „Ruhig“ zeigt `/` stattdessen `CalmPage`; die
 * volle Ansicht bleibt unter `/?ansicht=alles`.
 */
export default async function OverviewPage({ searchParams }: { searchParams: Promise<OverviewSearch> }) {
  const actor = await requirePageActor();
  const now = new Date();
  const sp = await searchParams;
  const start = await startPrefsOfRender(actor.userId);
  // Ruhig nur mit Einstellung und ohne `?ansicht=alles` (Link „Ganze Übersicht“, Lesezeichen).
  if (showCalm(start.startView, sp.ansicht)) return <CalmPage actor={actor} sp={sp} similar={start.similarShown} now={now} />;
  const loadToday = todayOverview(actor, now);
  const [projects, recent, drops, lastDrop, today, otherTasks, mail, resurfacing, quick] = await Promise.all([
    listVisibleProjects(actor),
    listRecentChanges(actor, { limit: RECENT_SHOWN }),
    getDropUsage(actor),
    latestDrop(actor),
    loadToday,
    // „Heute“ (überfällig + heute fällig) steht oben; die Liste darunter doppelt sie nicht.
    // Derselbe Bestand (React `cache`), also keine zweite Abfrage.
    loadToday.then((t) => listOverviewTasks(actor, 8, new Set([...t.overdue, ...t.today].map((x) => x.id)))),
    mailInboxNavState(actor),
    // „Wieder da“: eigene fällige Wiedervorlagen, nur lesbare Quellen; ein Fehler blendet den Abschnitt nur aus.
    listResurfacing(actor, { due: true, now, limit: 100 }).catch(() => ({ items: [], total: 0 })),
    // Schnelleingabe: Ziele, fester Eingang (nur mit Schreibrecht), Vorauswahl, Fokus, „Diktieren“ hervorheben.
    loadQuickNoteProps(actor, sp),
  ]);
  const { targets, capture } = quick;
  // Posteingang-Kachel nur mit eingeschaltetem und verbundenem Postfach; die Zahl nur aus dem Zwischenspeicher.
  const inbox = mail.enabled && mail.connected;
  const pendingMail = inbox ? await cachedPendingMail(actor).catch(() => null) : null;
  const editable = new Set(targets.map((t) => t.value));
  const dueRows = [...today.overdue, ...today.today];
  const calendar = await taskCalendarButtons(actor, [...dueRows, ...otherTasks]);
  const dateLabel = DATE_LABEL.format(now);
  const due = dueRows.length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h1 className="text-2xl font-semibold sm:text-[1.625rem]">Übersicht</h1>
        <span className="flex items-center gap-3 text-[0.8125rem] text-muted">
          <span className="hidden sm:inline">{dateLabel}</span>
          <HelpLink to="uebersicht" />
        </span>
      </div>

      <InstallHint />

      <div className={`grid gap-2 sm:gap-3.5 ${inbox ? "grid-cols-3" : "grid-cols-2"}`} data-testid="overview-tiles">
        <Tile
          href="#heute"
          label="Heute"
          value={dueText(today.today.length, today.overdue.length)}
          short={`${today.today.length} fällig${today.overdue.length ? ` · ${today.overdue.length} überfällig` : ""}`}
          detail={due === 0 ? "Keine Aufgabe für heute" : dueRows.slice(0, 2).map((t) => taskDisplayText(t)).join(" · ")}
          testId="tile-today"
        />
        {inbox && (
          <Tile
            href="/posteingang"
            label="Posteingang"
            value={pendingMail ? (pendingMail.count === 1 ? "1 Mail" : `${pendingMail.count} Mails`) : "Öffnen"}
            short={pendingMail ? `${pendingMail.count} Mails` : "→ Posteingang"}
            detail={
              pendingMail
                ? `noch nicht übernommen${pendingMail.folders.length ? ` · ${pendingMail.folders.join(", ")}` : ""}`
                : "Mails aus deinen gewählten Ordnern"
            }
            testId="tile-inbox"
          />
        )}
        <Tile
          href="/transfer"
          label="Transfer"
          value={drops.count === 1 ? "1 Eintrag" : `${drops.count} Einträge`}
          short={`${drops.count} Transfer`}
          detail={
            lastDrop
              ? `${lastDrop.deviceLabel ? `von ${lastDrop.deviceLabel}, ` : ""}${relativeTime(lastDrop.createdAt, now)}`
              : "Dateien und Texte zwischen deinen Geräten"
          }
          testId="overview-drops"
        />
      </div>

      {projects.length === 0 ? (
        <Welcome />
      ) : (
        <>
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] 2xl:grid-cols-[minmax(0,1fr)_28rem]">
            {/* Links bzw. am Handy direkt unter der Schnellnotiz: zuerst „Heute“ (was drängt), dann „Wieder da“
                (ruhig, ohne Zähler, nur wenn es etwas gibt), dann „Zuletzt geändert“ (zum Nachschlagen). */}
            <div className="flex min-w-0 flex-col gap-6">
              <TodaySummary today={today} now={now} editable={editable} calendar={calendar} />
              <ResurfaceSection items={resurfacing.items} now={now} />
              <Section title="Zuletzt geändert">
                <RecentList items={recent} now={now} selfId={actor.userId} />
              </Section>
            </div>
            {/* Schmal zuerst und als eine Zeile, die beim Antippen aufklappt. */}
            <section className="card order-first flex flex-col gap-3 max-sm:border-0 max-sm:bg-transparent max-sm:p-0 lg:order-none" id="schnellnotiz">
              <h2 className="text-base font-semibold max-sm:sr-only">{capture.state === "ok" ? "Schnelleingang" : "Schnellnotiz"}</h2>
              <QuickNoteBox q={quick} similar={start.similarShown} />
            </section>
          </div>

          <section className="flex min-w-0 flex-col gap-3 scroll-mt-4" data-testid="overview-tasks">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="section-label">{due > 0 ? "Weitere offene Aufgaben" : "Offene Aufgaben"}</h2>
              <Link href="/aufgaben" className="link inline-flex min-h-11 items-center text-sm sm:min-h-0" data-testid="overview-all-tasks">
                Alle Aufgaben →
              </Link>
            </div>
            {otherTasks.length === 0 && due > 0 ? (
              <p className="muted">Keine weiteren.</p>
            ) : otherTasks.length === 0 ? (
              <p className="muted">Keine offenen Aufgaben. Neue legst du oben in der Schnellnotiz mit „Aufgabe“ an — oder als Zeile wie „- [ ] Milch kaufen bis @Freitag“ in einer Notiz.</p>
            ) : (
              <RowList>
                {otherTasks.map((t) => (
                  <TaskRow key={t.id} t={t} now={now} canEdit={editable.has(targetValue(t.projectId, t.topicId))} showPlace="full" extra={calendar(t)} />
                ))}
              </RowList>
            )}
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
