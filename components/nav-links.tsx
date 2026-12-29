"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useRef, type ReactNode } from "react";

import { CountBadge } from "@/components/ui/badge";
import { bottomNavCurrent, isFullOverviewOpen, isNavActive, isQuickNewOpen } from "@/lib/preferences/nav";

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

/** Kleiner Zähler an einem Navigationspunkt (rot: Überfälliges). */
function Badge({ n, label, className = "" }: { n?: number; label?: string; className?: string }) {
  if (!n) return null;
  return (
    <CountBadge tone="danger" className={className} data-testid="nav-badge">
      <span aria-hidden="true">{n > 99 ? "99+" : n}</span>
      <span className="sr-only">{` (${label ?? n})`}</span>
    </CountBadge>
  );
}

export const isActive = isNavActive;

/**
 * Konto-Menü unten in der Seitenleiste (ab Tablet-Breite): Initiale und
 * Name bzw. E-Mail als Knopf, darüber Konto und laufende Version, Einstellungen, Hilfe, für Admins
 * Verwaltung und Benutzerverwaltung, Abmelden. Schmal übernimmt „Mehr“ in
 * der unteren Leiste dieselben Ziele. `compact`: nur die Initiale
 * (eingeklappte Leiste).
 */
export function AccountMenu({
  name,
  email,
  version,
  items: allItems,
  signOut,
  placement = "down",
  compact = false,
}: {
  name: string | null;
  email: string;
  /** Laufende Version (lib/version.ts), null = unbekannt, dann ohne Zeile. */
  version: string | null;
  items: NavItem[];
  signOut: () => Promise<void>;
  placement?: "up" | "down";
  compact?: boolean;
}) {
  const pathname = usePathname();
  const items = useMenuItems(allItems);
  const label = name?.trim() || email;
  const initial = (label.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toUpperCase();
  const current = items.filter((m) => isActive(pathname, m.href)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  const panelPos = placement === "up" ? "bottom-full left-0 mb-2" : "right-0 top-full mt-2";
  return (
    <MenuDetails
      className={compact ? "relative" : "relative w-full"}
      testId="account-menu"
      summaryLabel={`Konto: ${label}`}
      summaryClassName={`flex items-center gap-2.5 rounded-lg p-1.5 text-sm text-ink/85 hover:bg-surface-2 hover:text-ink ${compact ? "" : "w-full"}`}
      summary={
        <>
          <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-2 text-xs font-semibold text-ink">
            {initial}
          </span>
          <span aria-hidden="true" className={compact ? "sr-only" : "min-w-0 flex-1 truncate text-left"} data-testid="current-user">
            {label}
          </span>
        </>
      }
      panelClassName={`absolute ${panelPos} z-50 flex w-64 flex-col rounded-xl border border-line bg-surface p-1 shadow-lg`}
    >
      <p className="border-b border-line px-3 pb-2 pt-1.5 text-xs text-muted">
        Angemeldet als
        {name?.trim() && <span className="block truncate text-sm font-medium text-ink">{name}</span>}
        <span className="block truncate">{email}</span>
        {version && (
          <span className="block truncate" data-testid="app-version">
            Version {version}
          </span>
        )}
      </p>
      <nav aria-label="Konto" className="flex flex-col pt-1">
        {items.map((m) => (
          <Link
            key={m.href}
            href={m.href}
            aria-current={m.href === current ? "page" : undefined}
            className="flex min-h-9 items-center rounded-lg px-3 text-sm hover:bg-surface-2 aria-[current=page]:text-accent-700"
          >
            {m.label}
          </Link>
        ))}
      </nav>
      <form action={signOut} className="mt-1 border-t border-line pt-1">
        <button type="submit" className="flex min-h-9 w-full items-center rounded-lg px-3 text-left text-sm hover:bg-surface-2">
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
  "/aufgaben": icon(<path d="m3.5 6.5 1.5 1.5 3-3M3.5 12.5 5 14l3-3M3.5 18.5 5 20l3-3M11.5 7h9M11.5 13h9M11.5 19h9" />),
  "/notizen": icon(<path d="M6.5 3.5h8l4 4v12a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1zM14.5 3.5v4h4M8.5 12h7M8.5 15.5h7M8.5 8.5h3" />),
  "/projekte": icon(<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4l2 2h9A1.5 1.5 0 0 1 21 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z" />),
  "/suche": icon(
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </>,
  ),
  "/transfer": icon(<path d="M7 4v13m0 0-3.5-3.5M7 17l3.5-3.5M17 20V7m0 0-3.5 3.5M17 7l3.5 3.5" />),
  "/freigaben": icon(<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1.2 1.2M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1.2-1.2" />),
  "/hilfe": icon(
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.6 9.5a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.1-2.4 3.6M12 16.8v.01" />
    </>,
  ),
  "/posteingang": icon(<path d="M3.5 13.5 6 5h12l2.5 8.5V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19zM3.5 13.5H8l1.5 2.5h5l1.5-2.5h4.5" />),
  mehr: icon(
    <>
      <circle cx="5" cy="12" r="1.3" fill="currentColor" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" />
      <circle cx="19" cy="12" r="1.3" fill="currentColor" />
    </>,
  ),
};

const BAR_ITEM =
  "flex min-h-[3.25rem] w-full min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 text-[0.6875rem] font-medium text-muted aria-[current=page]:text-accent-700";

/**
 * Untere Leiste auf schmalen Bildschirmen: die häufigsten Ziele mit dem
 * Daumen erreichbar, der Rest (Einstellungen, Hilfe, Verwaltung und
 * Benutzerverwaltung für Admins, Abmelden) unter
 * „Mehr“. Funktioniert ohne JavaScript (details/summary); mit JavaScript
 * schließt sich „Mehr“ nach dem Navigieren und beim Tippen daneben.
 */
export function BottomNav({
  items,
  more: allMore,
  version,
  signOut,
  newHref,
  calm = false,
}: {
  items: NavItem[];
  more: NavItem[];
  /** Laufende Version unter „Abmelden“ — schmal gibt es kein Konto-Menü. */
  version: string | null;
  signOut: () => Promise<void>;
  /** Knopf „Neu“ in der Mitte (Schnellnotiz) — nur wenn es ein Ziel gibt. */
  newHref?: string;
  /** Ruhige Startansicht eingestellt: Der erste Punkt ist „Heute“ und gilt nicht für die ganze Übersicht. */
  calm?: boolean;
}) {
  const pathname = usePathname();
  // Der Bereich (app) rendert ohnehin dynamisch (Sitzungs-Cookie): Der Parameter
  // steht schon beim Rendern auf dem Server fest — die Markierung flackert nicht.
  const search = useSearchParams();
  const ansicht = search.get("ansicht");
  const quickNew = Boolean(newHref) && isQuickNewOpen(pathname, search.get("schnellnotiz"));
  const more = useMenuItems(allMore);
  const details = useRef<HTMLDetailsElement>(null);
  // Je der genaueste Eintrag („Benutzerverwaltung“ liegt unter „Verwaltung“); eine Notiz markiert „Notizen“ statt „Mehr“.
  const current = bottomNavCurrent(
    pathname,
    items.map((it) => it.href),
    more.map((m) => m.href),
    quickNew,
    calm && isFullOverviewOpen(pathname, ansicht),
  );
  const moreActive = current.more !== null;
  const moreCurrent = current.more;

  useEffect(() => {
    if (details.current) details.current.open = false;
    // Auch zwischen ruhiger und ganzer Übersicht (gleicher Pfad).
  }, [pathname, ansicht]);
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
      className="bottom-nav fixed inset-x-0 bottom-0 z-40 border-t border-line bg-sidebar/95 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] backdrop-blur sm:hidden"
      data-testid="bottom-nav"
    >
      <div className="mx-auto flex max-w-md items-stretch gap-0.5 px-1.5 py-1">
        {items.map((it, i) => (
          <Fragment key={it.href}>
            {/* „Neu“ in der Mitte: führt zur Schnellnotiz der Übersicht (Fokus im Textfeld). */}
            {newHref && i === Math.ceil(items.length / 2) && (
              <Link href={newHref} aria-current={quickNew ? "page" : undefined} className={`${BAR_ITEM} flex-1`} data-testid="bottom-nav-new">
                <span aria-hidden="true" className="flex h-[1.625rem] w-[1.625rem] items-center justify-center rounded-full bg-accent-600 text-white">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </span>
                <span>Neu</span>
              </Link>
            )}
            <Link href={it.href} aria-current={it.href === current.bar ? "page" : undefined} className={`${BAR_ITEM} flex-1`}>
              <span className="relative">
                {ICONS[it.href]}
                <Badge n={it.badge} label={it.badgeLabel} className="absolute -right-2.5 -top-1" />
              </span>
              <span className="max-w-full truncate">{it.label}</span>
            </Link>
          </Fragment>
        ))}
        <details ref={details} className="relative flex flex-1">
          <summary className={`${BAR_ITEM} cursor-pointer list-none [&::-webkit-details-marker]:hidden`} aria-current={moreActive ? "page" : undefined}>
            {ICONS.mehr}
            <span>Mehr</span>
          </summary>
          <div className="absolute bottom-full right-0 mb-2 flex w-56 flex-col rounded-xl border border-line bg-surface p-1 shadow-lg" data-testid="bottom-nav-more">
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
            {version && (
              <p className="truncate px-3 pb-1.5 pt-1 text-xs text-muted" data-testid="app-version-mobile">
                Version {version}
              </p>
            )}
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
