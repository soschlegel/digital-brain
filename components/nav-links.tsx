"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";

import { MenuDetails } from "./menu-details";
import { useInstallMode } from "./pwa/install-state";

export type NavItem = {
  href: string;
  label: string;
  /** Zähler am Punkt (z. B. überfällige Aufgaben), 0/fehlt = keiner. */
  badge?: number;
  badgeLabel?: string;
  /** Nur zeigen, solange die Seite nicht als installierte App läuft („App installieren“). */
  hideWhenInstalled?: boolean;
};

/** Menüeinträge ohne die, die in der installierten App nichts mehr zu tun haben. */
function useMenuItems(items: NavItem[]): NavItem[] {
  const installed = useInstallMode() === "installed";
  return installed ? items.filter((m) => !m.hideWhenInstalled) : items;
}

/** Kleiner Zähler an einem Navigationspunkt. */
function Badge({ n, label, className = "" }: { n?: number; label?: string; className?: string }) {
  if (!n) return null;
  return (
    <span className={`inline-flex min-w-[1.1rem] items-center justify-center rounded-full bg-danger px-1 text-[0.65rem] font-semibold leading-4 text-white ${className}`} data-testid="nav-badge">
      <span aria-hidden="true">{n > 99 ? "99+" : n}</span>
      <span className="sr-only">{` (${label ?? n})`}</span>
    </span>
  );
}

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Hauptnavigation oben (ab Tablet-Breite; schmal übernimmt die untere Leiste). Bricht nie um. */
export function NavLinks({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Hauptnavigation" className="hidden shrink-0 gap-0.5 sm:flex lg:gap-1">
      {items.map((it) => (
        <Link
          key={it.href}
          href={it.href}
          aria-current={isActive(pathname, it.href) ? "page" : undefined}
          className="whitespace-nowrap rounded-md px-2 py-1.5 text-sm text-muted lg:px-2.5 hover:bg-bg hover:text-ink aria-[current=page]:bg-accent-50 aria-[current=page]:text-accent-700"
        >
          {it.label}
          <Badge n={it.badge} label={it.badgeLabel} className="ml-1" />
        </Link>
      ))}
    </nav>
  );
}

/**
 * Konto-Menü rechts in der Kopfzeile (ab Tablet-Breite): Name bzw. E-Mail
 * als Knopf, darunter Einstellungen, Hilfe, für Admins Verwaltung und
 * Benutzerverwaltung, Abmelden. Hält die Kopfzeile einzeilig — schmal
 * übernimmt „Mehr“ in der unteren Leiste dieselben Ziele.
 */
export function AccountMenu({ name, email, items: allItems, signOut }: { name: string | null; email: string; items: NavItem[]; signOut: () => Promise<void> }) {
  const pathname = usePathname();
  const items = useMenuItems(allItems);
  const label = name?.trim() || email;
  const initial = (label.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toUpperCase();
  const current = items.filter((m) => isActive(pathname, m.href)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <MenuDetails
      className="relative"
      testId="account-menu"
      summaryLabel={`Konto: ${label}`}
      summaryClassName="flex items-center gap-2 rounded-full border border-line py-1 pl-1 pr-1 text-sm text-muted hover:bg-bg hover:text-ink lg:pr-3"
      summary={
        <>
          <span aria-hidden="true" className="flex h-7 w-7 items-center justify-center rounded-full bg-accent-50 text-xs font-semibold text-accent-700">
            {initial}
          </span>
          <span aria-hidden="true" className="hidden max-w-[12rem] truncate lg:inline" data-testid="current-user">
            {label}
          </span>
        </>
      }
      panelClassName="absolute right-0 top-full z-50 mt-2 flex w-64 flex-col rounded-lg border border-line bg-surface p-1 shadow-lg"
    >
      <p className="border-b border-line px-3 pb-2 pt-1.5 text-xs text-muted">
        Angemeldet als
        {name?.trim() && <span className="block truncate text-sm font-medium text-ink">{name}</span>}
        <span className="block truncate">{email}</span>
      </p>
      <nav aria-label="Konto" className="flex flex-col pt-1">
        {items.map((m) => (
          <Link
            key={m.href}
            href={m.href}
            aria-current={m.href === current ? "page" : undefined}
            className="flex min-h-9 items-center rounded-md px-3 text-sm hover:bg-bg aria-[current=page]:text-accent-700"
          >
            {m.label}
          </Link>
        ))}
      </nav>
      <form action={signOut} className="mt-1 border-t border-line pt-1">
        <button type="submit" className="flex min-h-9 w-full items-center rounded-md px-3 text-left text-sm hover:bg-bg">
          Abmelden
        </button>
      </form>
    </MenuDetails>
  );
}

const icon = (path: ReactNode) => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {path}
  </svg>
);

const ICONS: Record<string, ReactNode> = {
  "/": icon(<path d="M3 11.5 12 4l9 7.5M5.5 9.5V20h5v-5.5h3V20h5V9.5" />),
  "/projekte": icon(<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4l2 2h9A1.5 1.5 0 0 1 21 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z" />),
  "/suche": icon(
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </>,
  ),
  "/transfer": icon(<path d="M7 4v13m0 0-3.5-3.5M7 17l3.5-3.5M17 20V7m0 0-3.5 3.5M17 7l3.5 3.5" />),
  mehr: icon(
    <>
      <circle cx="5" cy="12" r="1.3" fill="currentColor" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" />
      <circle cx="19" cy="12" r="1.3" fill="currentColor" />
    </>,
  ),
};

const BAR_ITEM =
  "flex min-h-[3.25rem] w-full flex-col items-center justify-center gap-0.5 rounded-md px-1 text-[0.7rem] font-medium text-muted aria-[current=page]:text-accent-700";

/**
 * Untere Leiste auf schmalen Bildschirmen: die häufigsten Ziele mit dem
 * Daumen erreichbar, der Rest (Einstellungen, Hilfe, Verwaltung und
 * Benutzerverwaltung für Admins, Abmelden) unter
 * „Mehr“. Funktioniert ohne JavaScript (details/summary); mit JavaScript
 * schließt sich „Mehr“ nach dem Navigieren und beim Tippen daneben.
 */
export function BottomNav({ items, more: allMore, signOut }: { items: NavItem[]; more: NavItem[]; signOut: () => Promise<void> }) {
  const pathname = usePathname();
  const more = useMenuItems(allMore);
  const details = useRef<HTMLDetailsElement>(null);
  const moreActive = more.some((m) => isActive(pathname, m.href));
  // Nur der genaueste Eintrag gilt als aktiv („Benutzerverwaltung“ liegt unter „Verwaltung“).
  const moreCurrent = more.filter((m) => isActive(pathname, m.href)).sort((a, b) => b.href.length - a.href.length)[0]?.href;

  useEffect(() => {
    if (details.current) details.current.open = false;
  }, [pathname]);
  useEffect(() => {
    const close = (e: PointerEvent) => {
      const d = details.current;
      if (d?.open && !d.contains(e.target as Node)) d.open = false;
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);

  return (
    <nav
      aria-label="Hauptnavigation unten"
      className="bottom-nav fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] backdrop-blur sm:hidden"
      data-testid="bottom-nav"
    >
      <div className="mx-auto flex max-w-md items-stretch gap-1 px-2 py-1">
        {items.map((it) => (
          <Link key={it.href} href={it.href} aria-current={isActive(pathname, it.href) ? "page" : undefined} className={`${BAR_ITEM} flex-1`}>
            <span className="relative">
              {ICONS[it.href]}
              <Badge n={it.badge} label={it.badgeLabel} className="absolute -right-2.5 -top-1" />
            </span>
            <span>{it.label}</span>
          </Link>
        ))}
        <details ref={details} className="relative flex flex-1">
          <summary className={`${BAR_ITEM} cursor-pointer list-none [&::-webkit-details-marker]:hidden`} aria-current={moreActive ? "page" : undefined}>
            {ICONS.mehr}
            <span>Mehr</span>
          </summary>
          <div className="absolute bottom-full right-0 mb-2 flex w-56 flex-col rounded-lg border border-line bg-surface p-1 shadow-lg" data-testid="bottom-nav-more">
            {more.map((m) => (
              <Link
                key={m.href}
                href={m.href}
                aria-current={m.href === moreCurrent ? "page" : undefined}
                className="flex min-h-11 items-center rounded-md px-3 text-sm hover:bg-bg aria-[current=page]:text-accent-700"
              >
                {m.label}
              </Link>
            ))}
            <form action={signOut} className="mt-1 border-t border-line pt-1">
              <button type="submit" className="flex min-h-11 w-full items-center rounded-md px-3 text-left text-sm hover:bg-bg">
                Abmelden
              </button>
            </form>
          </div>
        </details>
      </div>
    </nav>
  );
}

/**
 * Reiter einer Projekt- oder Topicseite. `exact` für die Übersicht. Schmal
 * waagerecht scrollbar; der aktive Reiter wird in den sichtbaren Bereich geholt.
 */
export function Tabs({ items }: { items: Array<NavItem & { exact?: boolean }> }) {
  const pathname = usePathname();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = ref.current;
    const active = nav?.querySelector<HTMLElement>("[aria-current=page]");
    if (!nav || !active) return;
    const a = active.getBoundingClientRect();
    const n = nav.getBoundingClientRect();
    if (a.left < n.left || a.right > n.right) nav.scrollLeft += a.left - n.left - (n.width - a.width) / 2;
  }, [pathname]);
  return (
    <nav ref={ref} aria-label="Bereiche" className="-mb-px flex gap-1 overflow-x-auto border-b border-line [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {items.map((it) => {
        const active = it.exact ? pathname === it.href : isActive(pathname, it.href);
        return (
          <Link
            key={it.href}
            href={it.href}
            aria-current={active ? "page" : undefined}
            className="flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 border-transparent px-3 text-sm text-muted hover:text-ink aria-[current=page]:border-accent-600 aria-[current=page]:text-ink"
          >
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
}
