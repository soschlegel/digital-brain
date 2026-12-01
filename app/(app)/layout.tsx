import { cookies } from "next/headers";
import Link from "next/link";

import { HeaderSearch } from "@/components/header-search";
import { BottomNav, NavLinks, type NavItem } from "@/components/nav-links";
import { RealtimeProvider } from "@/components/realtime/realtime-provider";
import { AppBadge } from "@/components/reminders/app-badge";
import { WhatsNewNotice } from "@/components/release-notes/whats-new-notice";
import { canAdministrate } from "@/lib/access/rules";
import { getSessionState, requirePageActor } from "@/lib/auth/session";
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
  const items: NavItem[] = [
    { href: "/", label: "Übersicht", badge: overdue.count, badgeLabel: `${overdue.count} überfällig` },
    { href: "/projekte", label: "Projekte" },
    { href: "/suche", label: "Suche" },
    { href: "/transfer", label: "Transfer" },
    { href: "/einstellungen", label: "Einstellungen" },
    { href: "/hilfe", label: "Hilfe" },
  ];
  if (canAdministrate(actor)) items.push({ href: "/verwaltung", label: "Verwaltung" });
  const barItems = items.slice(0, 4);
  const moreItems = items.slice(4);
  // Am Handy die Benutzerverwaltung direkt unter „Mehr“ (oben erreicht man
  // sie über den Reiter in der Verwaltung). Nur Admins — die Seite prüft selbst.
  if (canAdministrate(actor)) moreItems.push({ href: "/verwaltung/benutzer", label: "Benutzerverwaltung" });

  // „Was ist neu?“: zuletzt gesehenes Release steht im Cookie des Browsers (je Nutzer).
  const releases = releaseNotes();
  const cookieName = seenCookieName(actor.userId);
  const whatsNew = releasesSince(releases, (await cookies()).get(cookieName)?.value);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-line bg-surface pt-[env(safe-area-inset-top)]">
        <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 py-2 ${PAGE_GUTTER}`}>
          <Link href="/" className="flex min-h-11 items-center gap-2 font-semibold sm:min-h-0">
            {/* eslint-disable-next-line @next/next/no-img-element -- kleines statisches Icon */}
            <img src="/icons/icon.svg" alt="" width={24} height={24} className="h-6 w-6" />
            Digital Brain
          </Link>
          <NavLinks items={items} />
          <HeaderSearch />
          <div className="ml-auto hidden items-center gap-2 sm:flex">
            <span className="hidden text-sm text-muted md:inline" data-testid="current-user">
              {session?.email}
            </span>
            <form action={signOutAction}>
              <button type="submit" className="btn">
                Abmelden
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className={`pb-bottom-nav w-full flex-1 pt-6 ${PAGE_GUTTER}`}>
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
      <BottomNav items={barItems} more={moreItems} signOut={signOutAction} />
      <AppBadge count={overdue.count} enabled={overdue.appBadge} />
    </div>
  );
}
