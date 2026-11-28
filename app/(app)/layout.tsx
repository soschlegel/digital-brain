import Link from "next/link";

import { HeaderSearch } from "@/components/header-search";
import { NavLinks, type NavItem } from "@/components/nav-links";
import { RealtimeProvider } from "@/components/realtime/realtime-provider";
import { canAdministrate } from "@/lib/access/rules";
import { signOut } from "@/lib/auth/auth";
import { getSessionState, requirePageActor } from "@/lib/auth/session";

/**
 * App-Rahmen aller angemeldeten Seiten. Die Navigation ist hier fest
 * angelegt — neue Bereiche ersetzen nur ihre Platzhalterseiten.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const actor = await requirePageActor();
  const session = await getSessionState();
  const items: NavItem[] = [
    { href: "/", label: "Übersicht" },
    { href: "/projekte", label: "Projekte" },
    { href: "/suche", label: "Suche" },
    { href: "/transfer", label: "Transfer" },
    { href: "/einstellungen", label: "Einstellungen" },
  ];
  if (canAdministrate(actor)) items.push({ href: "/verwaltung", label: "Verwaltung" });

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
          <Link href="/" className="font-semibold">
            Digital Brain
          </Link>
          <NavLinks items={items} />
          <HeaderSearch />
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden text-sm text-muted sm:inline" data-testid="current-user">
              {session?.email}
            </span>
            <form
              action={async () => {
                "use server";
                await signOut({ redirectTo: "/login" });
              }}
            >
              <button type="submit" className="btn">
                Abmelden
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
        {/* Eine Echtzeitverbindung je Tab für alle Seiten (Transfer, Indexstatus). */}
        <RealtimeProvider>{children}</RealtimeProvider>
      </main>
    </div>
  );
}
