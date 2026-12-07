import { cookies } from "next/headers";

import { LightboxHost } from "@/components/lightbox";
import { BottomNav, type NavItem } from "@/components/nav-links";
import { SameWindowLinks } from "@/components/pwa/same-window-links";
import { RealtimeProvider } from "@/components/realtime/realtime-provider";
import { AppBadge } from "@/components/reminders/app-badge";
import { WhatsNewNotice } from "@/components/release-notes/whats-new-notice";
import { MobileBar } from "@/components/shell/mobile-bar";
import { Sidebar, type ShellNavItem } from "@/components/shell/sidebar";
import { VisitTracker } from "@/components/shell/visit-tracker";
import { canAdministrate } from "@/lib/access/rules";
import { getSessionState, requirePageActor } from "@/lib/auth/session";
import { mailInboxNavState } from "@/lib/mail/account";
import { cachedPendingMail } from "@/lib/mail/inbox";
import { SIDEBAR_COLLAPSED, sidebarCookieName } from "@/lib/navigation/cookie";
import { loadSidebar } from "@/lib/navigation/service";
import { releasesSince, seenCookieName } from "@/lib/release-notes";
import { releaseNotes } from "@/lib/release-notes-data";
import { navTaskCounts } from "@/lib/reminders/today";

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
  // Zähler und Baum dürfen keine Seite verhindern — im Fehlerfall leer.
  const [tasks, projects, mail] = await Promise.all([
    navTaskCounts(actor).catch(() => ({ dueToday: 0, overdueAll: 0, overdue: 0, appBadge: false })),
    loadSidebar(actor).catch((err: unknown) => {
      console.error("[seitenleiste]", err);
      return [];
    }),
    // Posteingang nur, wenn ein Admin ihn eingeschaltet und die Person ihr Postfach verbunden hat.
    mailInboxNavState(actor),
  ]);
  const due = tasks.dueToday + tasks.overdueAll;
  const inbox = mail.enabled && mail.connected;
  // Zähler nur aus dem Zwischenspeicher der Liste (nie IMAP beim Seitenaufruf).
  const pendingMail = inbox ? await cachedPendingMail(actor).catch(() => null) : null;

  // Seitenleiste: „Heute“ springt zur Zusammenfassung auf der Übersicht.
  const sideItems: ShellNavItem[] = [
    { href: "/", label: "Übersicht", icon: "home", current: "exact" },
    {
      href: "/#heute",
      label: "Heute",
      icon: "today",
      current: "never",
      count: due,
      countLabel: due === 1 ? "1 Aufgabe fällig" : `${due} Aufgaben fällig`,
      badge: tasks.overdue,
      badgeLabel: `${tasks.overdue} überfällig`,
    },
    { href: "/notizen", label: "Notizen", icon: "notes" },
    ...(inbox
      ? [
          {
            href: "/posteingang",
            label: "Posteingang",
            icon: "inbox" as const,
            count: pendingMail?.count,
            countLabel: pendingMail ? `${pendingMail.count} noch nicht übernommen` : undefined,
          },
        ]
      : []),
    { href: "/projekte", label: "Projekte", icon: "folder", current: "exact" },
    { href: "/transfer", label: "Transfer", icon: "transfer" },
  ];
  // Am Handy unten vier Hauptpunkte; der Zähler steht an „Übersicht“ (dort ist „Heute“).
  // „Notizen“ statt „Projekte“: Projekte bleiben über die Schublade oben erreichbar.
  const bottomItems: NavItem[] = [
    { href: "/", label: "Übersicht", badge: tasks.overdue, badgeLabel: `${tasks.overdue} überfällig` },
    { href: "/notizen", label: "Notizen" },
    { href: "/suche", label: "Suche" },
    { href: "/transfer", label: "Transfer" },
  ];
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
  const cookieName = seenCookieName(actor.userId);
  const whatsNew = releasesSince(releases, jar.get(cookieName)?.value);
  // Am Handy steht der Posteingang unter „Mehr“ (die Leiste unten hat keinen Platz mehr).
  const moreItems: NavItem[] = inbox ? [{ href: "/posteingang", label: "Posteingang" }, ...accountItems] : accountItems;
  const collapsed = jar.get(sidebarCookieName(actor.userId))?.value === SIDEBAR_COLLAPSED;

  return (
    <div className="flex min-h-screen flex-col sm:flex-row">
      <a href="#inhalt" className="sr-only z-50 rounded-lg bg-accent-600 px-3 py-2 font-medium text-white focus:not-sr-only focus:fixed focus:left-3 focus:top-3">
        Zum Inhalt
      </a>
      <MobileBar projects={projects} />
      <Sidebar
        userId={actor.userId}
        items={sideItems}
        projects={projects}
        initiallyCollapsed={collapsed}
        account={{ name: session?.name ?? null, email: session?.email ?? "", items: accountItems, signOut: signOutAction }}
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
        <RealtimeProvider>{children}</RealtimeProvider>
      </main>
      <BottomNav items={bottomItems} more={moreItems} signOut={signOutAction} newHref="/?schnellnotiz=1" />
      <VisitTracker projects={projects} />
      <AppBadge count={tasks.overdue} enabled={tasks.appBadge} />
      {/* App-weit per Ereignisdelegation: Bilder groß ansehen, eigene Links im selben Fenster. */}
      <LightboxHost />
      <SameWindowLinks />
    </div>
  );
}
