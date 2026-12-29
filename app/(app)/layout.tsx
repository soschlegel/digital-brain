import { cookies } from "next/headers";
import { Suspense } from "react";

import { LightboxHost } from "@/components/lightbox";
import { RecentPlacesProvider } from "@/components/places/recent-places";
import { BottomNav, type NavItem } from "@/components/nav-links";
import { SameWindowLinks } from "@/components/pwa/same-window-links";
import { RealtimeProvider } from "@/components/realtime/realtime-provider";
import { AppBadge } from "@/components/reminders/app-badge";
import { WhatsNewNotice } from "@/components/release-notes/whats-new-notice";
import { KeyboardWatch } from "@/components/shell/keyboard-watch";
import { MobileBar } from "@/components/shell/mobile-bar";
import { QuickSwitcher } from "@/components/shell/quick-switcher";
import { Sidebar, type ShellNavItem } from "@/components/shell/sidebar";
import { ThemeSync } from "@/components/shell/theme-sync";
import { VisitTracker } from "@/components/shell/visit-tracker";
import { ToastHost } from "@/components/ui/toast";
import { canAdministrate } from "@/lib/access/rules";
import { getSessionState, requirePageActor } from "@/lib/auth/session";
import { mailInboxNavState } from "@/lib/mail/account";
import { cachedPendingMail } from "@/lib/mail/inbox";
import { SIDEBAR_COLLAPSED, sidebarCookieName } from "@/lib/navigation/cookie";
import { loadSidebar, recentPlaceKeysOf } from "@/lib/navigation/service";
import type { SwitcherPage } from "@/lib/navigation/switcher";
import { availableNavItems, splitBottomNav, visibleNavKeys, type NavKey } from "@/lib/preferences/nav";
import { DEFAULT_PREFERENCES, getPreferences, startPrefsOfRender } from "@/lib/preferences/service";
import { FULL_OVERVIEW_HREF } from "@/lib/preferences/start-view";
import { loadSettingsEntries } from "@/lib/preferences/settings-load";
import { releasesSince, seenCookieName } from "@/lib/release-notes";
import { releaseNotes } from "@/lib/release-notes-data";
import { navTaskCountsFor } from "@/lib/reminders/today";
import { isPublicSharingEnabled } from "@/lib/shares/settings";
import { appVersion } from "@/lib/version";

import { signOutAction } from "./sign-out-action";

/**
 * Seitenrand des Inhalts. Die Breite hat bewusst keine Obergrenze (Wunsch
 * des Eigentümers: breite Monitore ausnutzen); damit der Inhalt dort nicht am
 * Rand klebt, wächst der Rand mit (3 % der Fensterbreite). Am Handy bleibt
 * es bei 1rem bzw. dem sicheren Bereich, weil 3vw dort kleiner ist.
 */
const PAGE_GUTTER = "pl-[max(1rem,env(safe-area-inset-left),3vw)] pr-[max(1rem,env(safe-area-inset-right),3vw)]";

/**
 * App-Rahmen aller angemeldeten Seiten (docs/komponenten/oberflaeche.md):
 * ab Tablet-Breite links die Seitenleiste (Hauptpunkte, Projektbaum, Konto),
 * schmal oben eine Leiste mit der Projekt-Schublade und unten die
 * Hauptpunkte (docs/komponenten/mobil-pwa.md).
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const actor = await requirePageActor();
  const session = await getSessionState();
  const jar = await cookies();
  // Persönliche Einstellungen (Navigation, Reihenfolge, Farbschema); im Fehlerfall Standard.
  const [prefs, start] = await Promise.all([getPreferences(actor.userId).catch(() => DEFAULT_PREFERENCES), startPrefsOfRender(actor.userId)]);
  // Ruhige Startansicht: keine Zähler in der Navigation, kein App-Abzeichen (gar nicht erst abgefragt).
  const calm = start.startView === "ruhig";
  // Zähler und Baum dürfen keine Seite verhindern — im Fehlerfall leer.
  const [tasks, projects, mail, settings, shares] = await Promise.all([
    navTaskCountsFor(actor, start.startView).catch(() => ({ dueToday: 0, overdueAll: 0, overdue: 0, appBadge: false })),
    loadSidebar(actor, { order: prefs.projectOrder }).catch((err: unknown) => {
      console.error("[seitenleiste]", err);
      return [];
    }),
    // Posteingang nur, wenn ein Admin ihn eingeschaltet und die Person ihr Postfach verbunden hat.
    mailInboxNavState(actor),
    loadSettingsEntries(actor).catch(() => []),
    // „Freigaben“ nur bei eingeschalteten öffentlichen Links (sonst ist die Funktion unsichtbar).
    isPublicSharingEnabled().catch(() => false),
  ]);
  const due = tasks.dueToday + tasks.overdueAll;
  const inbox = mail.enabled && mail.connected;
  const visible = visibleNavKeys(prefs, { inbox, shares });
  // Zähler nur aus dem Zwischenspeicher der Liste (nie IMAP beim Seitenaufruf).
  // Ruhig: auch keine Mail-Zahl („ohne Gesamtzähler“) — dann auch kein Blick in den Zwischenspeicher.
  const pendingMail = !calm && inbox && visible.includes("posteingang") ? await cachedPendingMail(actor).catch(() => null) : null;

  // Seitenleiste: die eingeschalteten Hauptpunkte (Einstellungen → Navigation).
  // „Heute“ springt zur Zusammenfassung auf der Übersicht. Ruhig ist „/“
  // selbst „Heute“: dann führt „Heute“ dorthin und „Übersicht“ zur vollen
  // Ansicht — zwei Punkte, zwei Ziele (ist „Heute“ ausgeblendet, bleibt
  // „Übersicht“ auf „/“, sonst wäre die ruhige Startseite nur übers Logo erreichbar).
  const calmHeute = calm && visible.includes("heute");
  const SIDE: Record<NavKey, ShellNavItem> = {
    uebersicht: calmHeute ? { href: FULL_OVERVIEW_HREF, label: "Übersicht", icon: "home", current: "full" } : { href: "/", label: "Übersicht", icon: "home", current: "exact" },
    heute: calm
      ? { href: "/", label: "Heute", icon: "today", current: "calm" }
      : {
          href: "/#heute",
          label: "Heute",
          icon: "today",
          current: "never",
          count: due,
          countLabel: due === 1 ? "1 Aufgabe fällig" : `${due} Aufgaben fällig`,
          badge: tasks.overdue,
          badgeLabel: `${tasks.overdue} überfällig`,
        },
    aufgaben: { href: "/aufgaben", label: "Aufgaben", icon: "tasks", current: "exact" },
    notizen: { href: "/notizen", label: "Notizen", icon: "notes" },
    posteingang: {
      href: "/posteingang",
      label: "Posteingang",
      icon: "inbox",
      count: pendingMail?.count,
      countLabel: pendingMail ? `${pendingMail.count} noch nicht übernommen` : undefined,
    },
    projekte: { href: "/projekte", label: "Projekte", icon: "folder", current: "exact" },
    transfer: { href: "/transfer", label: "Transfer", icon: "transfer" },
    freigaben: { href: "/freigaben", label: "Freigaben", icon: "share" },
    suche: { href: "/suche", label: "Suche", icon: "search" },
    hilfe: { href: "/hilfe", label: "Hilfe", icon: "help" },
  };
  const sideItems = visible.map((k) => SIDE[k]);
  // Am Handy unten höchstens drei Hauptpunkte (BOTTOM_MAX), der Rest unter „Mehr“
  // (lib/preferences/nav.ts); der Zähler „überfällig“ steht an „Übersicht“
  // (dort ist „Heute“). Projekte bleiben zusätzlich über die Schublade oben erreichbar.
  const bottom = splitBottomNav(visible);
  // Ruhig: unten heißt der erste Punkt „Heute“ und führt auf die ruhige Startseite, ohne Zähler.
  const toBottom = (k: NavKey): NavItem =>
    k === "uebersicht"
      ? calm
        ? { href: "/", label: "Heute" }
        : { href: "/", label: "Übersicht", badge: tasks.overdue, badgeLabel: `${tasks.overdue} überfällig` }
      : { href: SIDE[k].href, label: SIDE[k].label };
  const bottomItems = bottom.bar.map(toBottom);
  // Seltener gebraucht: im Konto-Menü, schmal unter „Mehr“. Die
  // Benutzerverwaltung steht direkt darin (sonst nur über den Reiter der
  // Verwaltung erreichbar). Nur Admins — die Seiten prüfen selbst.
  const accountItems: NavItem[] = [
    { href: "/einstellungen", label: "Einstellungen" },
    { href: "/hilfe", label: "Hilfe" },
    // Führt zu Einstellungen → App; in der installierten App ausgeblendet.
    { href: "/einstellungen/app", label: "App installieren", hideWhenInstalled: true },
  ];
  if (canAdministrate(actor)) {
    accountItems.push({ href: "/verwaltung", label: "Verwaltung" }, { href: "/verwaltung/benutzer", label: "Benutzerverwaltung" });
  }

  // „Was ist neu?“: zuletzt gesehenes Release steht im Cookie des Browsers (je Nutzer).
  const releases = releaseNotes();
  const version = appVersion();
  const cookieName = seenCookieName(actor.userId);
  const whatsNew = releasesSince(releases, jar.get(cookieName)?.value);
  // Am Handy: Hauptpunkte, die unten keinen Platz haben, stehen unter „Mehr“ vor dem Konto-Menü.
  // Ruhig heißt der erste Punkt unten „Heute“ — die ganze Übersicht steht dann zuerst unter „Mehr“
  // (auch bei ausgeblendetem „Heute“: „Übersicht“ ist fest und unten sonst nicht zu finden).
  const overflow = [...(calm ? [{ href: FULL_OVERVIEW_HREF, label: "Übersicht" }] : []), ...bottom.more.map(toBottom)];
  const moreItems: NavItem[] = [...overflow, ...accountItems.filter((a) => !overflow.some((o) => o.href === a.href))];
  const collapsed = jar.get(sidebarCookieName(actor.userId))?.value === SIDEBAR_COLLAPSED;

  // Schnellwechsler: alle Seiten der App, auch ausgeblendete Bereiche, dazu die Einstellungen.
  const switcherPages: SwitcherPage[] = [
    ...availableNavItems({ inbox, shares }).map((it) => ({ label: it.label, href: it.href, group: "Bereiche" as const, keywords: [it.hint, ...(it.keywords ?? [])] })),
    { label: "Neuigkeiten", href: "/neuigkeiten", group: "Bereiche", keywords: ["Was ist neu", "Änderungen", "Release"] },
    // Bewusst kein Punkt der Hauptnavigation, nur hier und aus der Suche erreichbar.
    { label: "Stichworte", href: "/stichworte", group: "Bereiche", keywords: ["Tags", "Schlagworte", "Schlagwörter", "Hashtag"] },
    { label: "Einstellungen", href: "/einstellungen", group: "Einstellungen", keywords: ["Konto", "Profil"] },
    ...settings.map((e) => ({ label: e.label, href: e.href, group: e.group === "instanz" ? ("Verwaltung" as const) : ("Einstellungen" as const), keywords: e.keywords })),
  ];

  return (
    <div className="flex min-h-screen flex-col sm:flex-row">
      <a href="#inhalt" className="sr-only z-50 rounded-lg bg-accent-600 px-3 py-2 font-medium text-white focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
        Zum Inhalt
      </a>
      <KeyboardWatch />
      <MobileBar projects={projects} items={sideItems} />
      <Sidebar
        userId={actor.userId}
        items={sideItems}
        projects={projects}
        initiallyCollapsed={collapsed}
        account={{ name: session?.name ?? null, email: session?.email ?? "", version, items: accountItems, signOut: signOutAction }}
      />
      <main id="inhalt" tabIndex={-1} className={`pb-bottom-nav w-full min-w-0 flex-1 pt-4 outline-none sm:pt-7 ${PAGE_GUTTER}`}>
        {whatsNew.show.length > 0 && (
          <WhatsNewNotice
            // Betreiberhinweise gehören nicht in den Hinweis für alle.
            releases={whatsNew.show.map((r) => ({ ...r, ops: [] }))}
            more={whatsNew.more}
            latestId={releases[0].id}
            cookieName={cookieName}
          />
        )}
        {/* Eine Echtzeitverbindung je Tab für alle Seiten (Transfer, Indexstatus). */}
        <RealtimeProvider>
          <RecentPlacesProvider keys={recentPlaceKeysOf(projects)}>{children}</RecentPlacesProvider>
        </RealtimeProvider>
      </main>
      <BottomNav items={bottomItems} more={moreItems} version={version} signOut={signOutAction} newHref="/?schnellnotiz=1" calm={calm} />
      {/* Liest den Parameter „ort“ der Notizen-Ansicht (useSearchParams). */}
      <Suspense fallback={null}>
        <VisitTracker projects={projects} />
      </Suspense>
      <QuickSwitcher projects={projects} pages={switcherPages} />
      <ThemeSync theme={prefs.theme} />
      <AppBadge count={tasks.overdue} enabled={tasks.appBadge} />
      {/* App-weit per Ereignisdelegation: Bilder groß ansehen, eigene Links im selben Fenster. */}
      <LightboxHost />
      <SameWindowLinks />
      {/* Kurze Meldungen mit „Rückgängig“ (components/ui/toast.tsx) — auch „Erledigt · Rückgängig“
          nach dem Abhaken in Listen, außerhalb der Zeile, die danach verschwindet. */}
      <ToastHost />
    </div>
  );
}
