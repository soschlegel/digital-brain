import { cookies } from "next/headers";
import Link from "next/link";

import { HeaderSearch } from "@/components/header-search";
import { LightboxHost } from "@/components/lightbox";
import { AccountMenu, BottomNav, NavLinks, type NavItem } from "@/components/nav-links";
import { SameWindowLinks } from "@/components/pwa/same-window-links";
import { RealtimeProvider } from "@/components/realtime/realtime-provider";
import { AppBadge } from "@/components/reminders/app-badge";
import { WhatsNewNotice } from "@/components/release-notes/whats-new-notice";
import { canAdministrate } from "@/lib/access/rules";
import { getSessionState, requirePageActor } from "@/lib/auth/session";
import { mailInboxNavState } from "@/lib/mail/account";
import { releasesSince, seenCookieName } from "@/lib/release-notes";
import { releaseNotes } from "@/lib/release-notes-data";
import { overdueCount } from "@/lib/reminders/today";

import { signOutAction } from "./sign-out-action";

/**
 * Seitenrand von Kopfzeile und Inhalt — beide nutzen denselben, damit sie
 * bündig bleiben. Die Breite hat bewusst keine Obergrenze (Wunsch des
 * Eigentümers: breite Monitore ausnutzen); damit der Inhalt dort nicht am
 * Rand klebt, wächst der Rand mit (3 % der Fensterbreite). Am Handy bleibt
 * es bei 1rem bzw. dem sicheren Bereich, weil 3vw dort kleiner ist.
 */
const PAGE_GUTTER = "pl-[max(1rem,env(safe-area-inset-left),3vw)] pr-[max(1rem,env(safe-area-inset-right),3vw)]";

/**
 * App-Rahmen aller angemeldeten Seiten. Die Navigation ist hier fest
 * angelegt — neue Bereiche ersetzen nur ihre Platzhalterseiten. Schmal
 * (Handy): Kopfzeile nur mit Logo und Suche, die Ziele in der unteren
 * Leiste (docs/komponenten/mobil-pwa.md).
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const actor = await requirePageActor();
  const session = await getSessionState();
  // Zähler überfälliger Aufgaben an „Übersicht“ (dort steht „Heute“). Ein
  // Fehler hier darf keine Seite verhindern.
  const overdue = await overdueCount(actor).catch(() => ({ count: 0, appBadge: false }));
  // Hauptziele: oben in der Kopfzeile, schmal in der unteren Leiste.
  const mainItems: NavItem[] = [
    { href: "/", label: "Übersicht", badge: overdue.count, badgeLabel: `${overdue.count} überfällig` },
    { href: "/projekte", label: "Projekte" },
    { href: "/suche", label: "Suche" },
    { href: "/transfer", label: "Transfer" },
  ];
  // Seltener gebraucht: oben im Konto-Menü, schmal unter „Mehr“. Die
  // Benutzerverwaltung steht direkt darin (sonst nur über den Reiter der
  // Verwaltung erreichbar). Nur Admins — die Seiten prüfen selbst.
  // Posteingang nur, wenn ein Admin ihn eingeschaltet und die Person ihr Postfach verbunden hat.
  const mail = await mailInboxNavState(actor);
  const accountItems: NavItem[] = [
    ...(mail.enabled && mail.connected ? [{ href: "/posteingang", label: "Posteingang" }] : []),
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
  const whatsNew = releasesSince(releases, (await cookies()).get(cookieName)?.value);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-line bg-surface pt-[env(safe-area-inset-top)]">
        {/* Einzeilig: Logo, Hauptziele, Suchfeld, Konto-Menü. Schmal nur das Logo
            (Ziele und Suche in der unteren Leiste), damit der Inhalt früh beginnt. */}
        <div className={`flex items-center gap-x-3 py-2 lg:gap-x-4 ${PAGE_GUTTER}`}>
          <Link href="/" className="flex min-h-11 shrink-0 items-center gap-2 font-semibold sm:min-h-0">
            {/* eslint-disable-next-line @next/next/no-img-element -- kleines statisches Icon */}
            <img src="/icons/icon.svg" alt="" width={24} height={24} className="h-6 w-6" />
            {/* Mittlere Breite: nur das Symbol, der Name bleibt für Screenreader. */}
            <span className="sm:sr-only lg:not-sr-only">Digital Brain</span>
          </Link>
          <NavLinks items={mainItems} />
          <HeaderSearch />
          <div className="ml-auto hidden sm:block">
            <AccountMenu name={session?.name ?? null} email={session?.email ?? ""} items={accountItems} signOut={signOutAction} />
          </div>
        </div>
      </header>
      <main className={`pb-bottom-nav w-full flex-1 pt-4 sm:pt-6 ${PAGE_GUTTER}`}>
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
      <BottomNav items={mainItems} more={accountItems} signOut={signOutAction} />
      <AppBadge count={overdue.count} enabled={overdue.appBadge} />
      {/* App-weit per Ereignisdelegation: Bilder groß ansehen, eigene Links im selben Fenster. */}
      <LightboxHost />
      <SameWindowLinks />
    </div>
  );
}
