import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";

import { HelpLink } from "@/components/HelpLink";
import { ActionForm } from "@/components/action-form";
import { QuickNote } from "@/components/overview/quick-note";
import { InstallHint } from "@/components/pwa/install-hint";
import { RecentList } from "@/components/overview/recent-list";
import { ResurfaceSection } from "@/components/resurface/resurface-section";
import { ProjectFields } from "@/components/project-fields";
import { LiveRefresh } from "@/components/realtime/live-refresh";
import { listVisibleProjects } from "@/lib/access";
import { requirePageActor } from "@/lib/auth/session";
import { captureVoiceAvailable, getCaptureInbox } from "@/lib/capture/settings";
import { BOOKMARK_EVENTS } from "@/lib/bookmarks/events";
import { Section } from "@/components/ui/rows";
import { relativeTime } from "@/lib/dates/relative";
import { getDropUsage, latestDrop } from "@/lib/drops/service";
import { mailInboxNavState } from "@/lib/mail/account";
import { cachedPendingMail } from "@/lib/mail/inbox";
import { listNoteTargets, listRecentChanges, parseQuickKind, QUICK_NOTE_KIND_COOKIE, QUICK_NOTE_TARGET_COOKIE, targetValue } from "@/lib/overview/service";
import { taskCalendarButtons } from "@/components/calendar/task-calendar";
import { TaskRow } from "@/components/tasks/tasks-pages";
import { TodaySummary } from "@/components/reminders/today-summary";
import { loadWritableChoices } from "@/lib/places/choices";
import { todayOverview } from "@/lib/reminders/today";
import { listResurfacing } from "@/lib/resurface/service";
import { taskDisplayText } from "@/lib/tasks/display";
import { listOverviewTasks } from "@/lib/tasks/service";

import { quickNoteAction, startVoiceNoteAction, undoCaptureAction } from "./overview-actions";
import { createProjectAction } from "./projekte/actions";

export const metadata: Metadata = { title: "Übersicht" };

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
      <span className="truncate text-xs text-muted sm:hidden">{short.split(" ").slice(1).join(" ")}</span>
      <span className="hidden truncate text-[0.8125rem] text-muted sm:block">{detail}</span>
    </Link>
  );
}

/**
 * Startseite nach der Anmeldung (docs/komponenten/uebersicht.md): Kacheln
 * (heute fällig, Posteingang falls verbunden, Transfer), zuletzt Geändertes (nur Lesbares, gefiltert in
 * lib/overview über lib/access), Schnellnotiz, Aufgaben. Neue Nutzer ohne
 * Projekt sehen stattdessen den Einstieg „Erstes Projekt anlegen“.
 */
export default async function OverviewPage({ searchParams }: { searchParams: Promise<{ schnellnotiz?: string; sprache?: string }> }) {
  const actor = await requirePageActor();
  const now = new Date();
  const [projects, recent, targets, drops, lastDrop, openTasks, today, mail, places, resurfacing] = await Promise.all([
    listVisibleProjects(actor),
    listRecentChanges(actor, { limit: 15 }),
    listNoteTargets(actor),
    getDropUsage(actor),
    latestDrop(actor),
    listOverviewTasks(actor, 8),
    todayOverview(actor, now),
    mailInboxNavState(actor),
    loadWritableChoices(actor, "colon"),
    // „Wieder da“: eigene fällige Wiedervorlagen, nur lesbare Quellen; ein Fehler blendet den Abschnitt nur aus.
    listResurfacing(actor, { due: true, now, limit: 100 }).catch(() => ({ items: [], total: 0 })),
  ]);
  // Schnelleingang: fester Eingang (nur wenn dort noch Schreibrecht besteht) und ob Sprachnotizen dort gehen.
  const capture = await getCaptureInbox(actor).catch(() => ({ state: "none" as const }));
  const voice = capture.state === "ok" ? await captureVoiceAvailable(capture) : false;
  // Posteingang-Kachel nur mit eingeschaltetem und verbundenem Postfach; die Zahl nur aus dem Zwischenspeicher.
  const inbox = mail.enabled && mail.connected;
  const pendingMail = inbox ? await cachedPendingMail(actor).catch(() => null) : null;
  const editable = new Set(targets.map((t) => t.value));
  // „Heute“ (überfällig + heute fällig) steht oben; die Liste darunter doppelt sie nicht.
  const dueRows = [...today.overdue, ...today.today];
  const todayIds = new Set(dueRows.map((t) => t.id));
  const otherTasks = openTasks.filter((t) => !todayIds.has(t.id));
  const calendar = await taskCalendarButtons(actor, [...today.overdue, ...today.today, ...otherTasks]);
  const jar = await cookies();
  const remembered = jar.get(QUICK_NOTE_TARGET_COOKIE)?.value ?? "";
  const defaultKind = parseQuickKind(jar.get(QUICK_NOTE_KIND_COOKIE)?.value);
  const defaultTarget = targets.some((t) => t.value === remembered) ? remembered : (targets[0]?.value ?? "");
  // Verknüpfung „Schnellnotiz“ der installierten App (app/manifest.ts) und „Neu“ unten: Textfeld gleich im Fokus.
  const sp = await searchParams;
  const focusQuickNote = Boolean(sp.schnellnotiz);
  // Verknüpfung „Sprachnotiz“: gleich aufnehmen (nur, wo es Sprachnotizen gibt).
  const recordNow = voice && sp.sprache === "1";
  const dateLabel = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Berlin" }).format(now);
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
          label="Heute fällig"
          value={due === 1 ? "1 Aufgabe" : `${due} Aufgaben`}
          short={`${due} heute fällig`}
          detail={due === 0 ? "Nichts fällig" : dueRows.slice(0, 2).map((t) => taskDisplayText(t)).join(" · ")}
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
      ) : (
        <>
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] 2xl:grid-cols-[minmax(0,1fr)_28rem]">
            {/* Links bzw. am Handy direkt unter der Schnellnotiz: „Wieder da“ (ruhig, ohne Zähler,
                nur wenn es etwas gibt — was man sich zum Wiedersehen gemerkt hat), dann „Zuletzt geändert“. */}
            <div className="flex min-w-0 flex-col gap-6">
              <ResurfaceSection items={resurfacing.items} now={now} />
              <Section title="Zuletzt geändert">
                <RecentList items={recent} now={now} selfId={actor.userId} />
              </Section>
            </div>
            {/* Schmal zuerst und als eine Zeile, die beim Antippen aufklappt. */}
            <section className="card order-first flex flex-col gap-3 max-sm:border-0 max-sm:bg-transparent max-sm:p-0 lg:order-none" id="schnellnotiz">
              <h2 className="text-base font-semibold max-sm:sr-only">{capture.state === "ok" ? "Schnelleingang" : "Schnellnotiz"}</h2>
              {targets.length === 0 ? (
                <p className="muted">Du hast nirgends Schreibrecht — Notizen lassen sich nur in Projekten mit Recht „Bearbeiten“ anlegen.</p>
              ) : (
                <QuickNote
                  key={recordNow ? "sprache" : focusQuickNote ? "fokus" : "normal"}
                  action={quickNoteAction}
                  inbox={capture.state === "ok" ? { value: capture.target, label: capture.label, projectId: capture.projectId, topicId: capture.topicId } : null}
                  undo={capture.state === "ok" ? undoCaptureAction : null}
                  voice={voice ? { start: startVoiceNoteAction, autoStart: recordNow } : null}
                  targets={targets.map((t) => ({ value: t.value, label: t.label }))}
                  places={places}
                  defaultTarget={defaultTarget}
                  defaultKind={defaultKind}
                  autoFocus={focusQuickNote}
                  collapsible
                />
              )}
            </section>
          </div>

          {/* Auf breiten Schirmen nicht über die ganze Breite ziehen (Lesbarkeit). */}
          <section className="flex min-w-0 max-w-4xl flex-col gap-3 scroll-mt-4" data-testid="overview-tasks">
            <TodaySummary today={today} now={now} editable={editable} calendar={calendar} />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <h2 className="section-label">{todayIds.size > 0 ? "Weitere offene Aufgaben" : "Offene Aufgaben"}</h2>
              <Link href="/aufgaben" className="link inline-flex min-h-11 items-center text-sm sm:min-h-0" data-testid="overview-all-tasks">
                Alle Aufgaben →
              </Link>
            </div>
            {openTasks.length === 0 ? (
              <p className="muted">Keine offenen Aufgaben. Neue legst du oben in der Schnellnotiz mit „Aufgabe“ an — oder als Zeile wie „- [ ] Milch kaufen bis Freitag“ in einer Notiz.</p>
            ) : otherTasks.length === 0 ? (
              <p className="muted">Keine weiteren.</p>
            ) : (
              <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface dark:border-transparent">
                {otherTasks.map((t) => (
                  <TaskRow key={t.id} t={t} now={now} canEdit={editable.has(targetValue(t.projectId, t.topicId))} showPlace="full" extra={calendar(t)} />
                ))}
              </ul>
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
