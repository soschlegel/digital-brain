"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState, type ComponentType } from "react";

import { CountBadge } from "@/components/ui/badge";
import { SIDEBAR_COLLAPSED, SIDEBAR_EXPANDED, sidebarCookieName } from "@/lib/navigation/cookie";
import type { SidebarProject } from "@/lib/navigation/service";
import { isSideItemCurrent, type NavMatch } from "@/lib/preferences/nav";

import { AccountMenu, type NavItem } from "../nav-links";
import { FolderIcon, HelpIcon, HomeIcon, InboxIcon, NotesIcon, SearchIcon, ShareLinkIcon, SidebarIcon, TasksIcon, TodayIcon, TransferIcon } from "./icons";
import { useSeenPlaces } from "./places";
import { ProjectTile } from "./project-color";
import { NewDot, ProjectTree } from "./project-tree";
import { openQuickSwitcherFromLink } from "./quick-switcher";

export type IconKey = "home" | "today" | "tasks" | "notes" | "folder" | "inbox" | "transfer" | "share" | "search" | "help";
const ICON: Record<IconKey, ComponentType<{ className?: string; size?: number }>> = {
  home: HomeIcon,
  today: TodayIcon,
  tasks: TasksIcon,
  notes: NotesIcon,
  folder: FolderIcon,
  inbox: InboxIcon,
  transfer: TransferIcon,
  share: ShareLinkIcon,
  search: SearchIcon,
  help: HelpIcon,
};

export type ShellNavItem = NavItem & {
  icon: IconKey;
  /** Wann der Punkt „aktuell“ ist (lib/preferences/nav.ts). */
  current?: NavMatch;
  /** Neutrale Zahl rechts (z. B. heute fällig). */
  count?: number;
  countLabel?: string;
};

export type AccountProps = { name: string | null; email: string; version: string | null; items: NavItem[]; signOut: () => Promise<void> };

/** Zähler am Punkt: rot für Überfälliges (`badge`), sonst grau (`count`). */
function Counts({ it }: { it: ShellNavItem }) {
  return (
    <>
      {it.count ? (
        <span className="ml-auto text-xs text-muted" data-testid="nav-count">
          <span aria-hidden="true">{it.count > 99 ? "99+" : it.count}</span>
          <span className="sr-only">{` (${it.countLabel ?? it.count})`}</span>
        </span>
      ) : null}
      {it.badge ? (
        <CountBadge tone="danger" className={it.count ? "" : "ml-auto"} data-testid="nav-badge">
          <span aria-hidden="true">{it.badge > 99 ? "99+" : it.badge}</span>
          <span className="sr-only">{` (${it.badgeLabel ?? it.badge})`}</span>
        </CountBadge>
      ) : null}
    </>
  );
}

const NAV_ROW =
  "flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm text-ink/85 hover:bg-surface-2 hover:text-ink aria-[current=page]:bg-surface-2 aria-[current=page]:font-medium aria-[current=page]:text-ink";

/** Hauptpunkte als Zeilen mit Symbol und Zähler — breite Seitenleiste und Handy-Schublade. */
export function NavRows({ items, pathname, ansicht }: { items: ShellNavItem[]; pathname: string; ansicht: string | null }) {
  return (
    <>
      {items.map((it) => {
        const Icon = ICON[it.icon];
        return (
          <Link key={it.href} href={it.href} aria-current={isSideItemCurrent(pathname, ansicht, it) ? "page" : undefined} className={NAV_ROW}>
            <Icon size={18} className="text-muted" />
            <span>{it.label}</span>
            <Counts it={it} />
          </Link>
        );
      })}
    </>
  );
}

/**
 * Seitenleiste ab Tablet-Breite (docs/komponenten/oberflaeche.md): Logo,
 * Suche, Hauptpunkte, Projektbaum, Konto. Einklappbar zu einer schmalen
 * Symbolleiste; der Zustand steht im Cookie und wird schon auf dem Server
 * gelesen (kein Springen beim Laden).
 */
export function Sidebar({
  userId,
  items,
  projects,
  initiallyCollapsed,
  account,
}: {
  userId: string;
  items: ShellNavItem[];
  projects: SidebarProject[];
  initiallyCollapsed: boolean;
  account: AccountProps;
}) {
  const pathname = usePathname();
  // Steht wie in `BottomNav` schon beim Rendern auf dem Server fest.
  const ansicht = useSearchParams().get("ansicht");
  const [collapsed, setCollapsed] = useState(initiallyCollapsed);
  const { current, projectNew, topicNew } = useSeenPlaces(projects);

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    // Je Person im Browser gemerkt; der Server liest es beim nächsten Rendern (kein Springen beim Laden).
    document.cookie = `${sidebarCookieName(userId)}=${next ? SIDEBAR_COLLAPSED : SIDEBAR_EXPANDED}; path=/; max-age=31536000; samesite=lax`;
  }

  const toggleButton = (
    <button
      type="button"
      onClick={toggle}
      aria-expanded={!collapsed}
      aria-controls="seitenleiste"
      aria-label={collapsed ? "Seitenleiste ausklappen" : "Seitenleiste einklappen"}
      title={collapsed ? "Seitenleiste ausklappen" : "Seitenleiste einklappen"}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"
      data-testid="sidebar-toggle"
    >
      <SidebarIcon />
    </button>
  );

  return (
    <aside
      id="seitenleiste"
      aria-label="Seitenleiste"
      data-collapsed={collapsed ? "1" : "0"}
      data-testid="sidebar"
      className={`sticky top-0 hidden h-screen shrink-0 flex-col gap-4 border-r border-line bg-sidebar py-4 pl-[max(0.75rem,env(safe-area-inset-left))] pr-3 sm:flex ${collapsed ? "w-[4.25rem] items-center !px-2" : "w-64"}`}
    >
      <div className={`flex items-center gap-2 ${collapsed ? "flex-col" : "pl-1.5"}`}>
        <Link href="/" className="flex min-w-0 flex-1 items-center gap-2.5 font-semibold" title={collapsed ? "Digital Brain" : undefined}>
          {/* eslint-disable-next-line @next/next/no-img-element -- kleines statisches Icon */}
          <img src="/icons/icon.svg" alt="" width={28} height={28} className="h-7 w-7 rounded-lg" />
          <span className={collapsed ? "sr-only" : "truncate text-[0.9375rem]"}>Digital Brain</span>
        </Link>
        {toggleButton}
      </div>

      {collapsed ? (
        <Link
          href="/suche"
          onClick={openQuickSwitcherFromLink}
          aria-haspopup="dialog"
          aria-keyshortcuts="Control+K Meta+K /"
          aria-label="Suchen oder springen …"
          title="Suchen oder springen ( Strg K )"
          className="flex h-10 w-10 items-center justify-center rounded-lg border border-line bg-bg text-muted hover:text-ink" data-testid="sidebar-search">
          <SearchIcon />
        </Link>
      ) : (
        <Link
          href="/suche"
          onClick={openQuickSwitcherFromLink}
          aria-haspopup="dialog"
          aria-keyshortcuts="Control+K Meta+K /"
          className="flex items-center justify-between gap-2 whitespace-nowrap rounded-lg border border-line bg-bg px-3 py-2 text-[0.8125rem] text-muted hover:text-ink"
          data-testid="sidebar-search"
        >
          <span className="flex min-w-0 items-center gap-2 truncate">
            <SearchIcon size={16} />
            Suchen oder springen …
          </span>
          <kbd aria-hidden="true" className="rounded border border-line px-1.5 font-sans text-[0.6875rem]">
            Strg K
          </kbd>
        </Link>
      )}

      <nav aria-label="Hauptnavigation" className={`flex flex-col gap-0.5 ${collapsed ? "items-center" : ""}`}>
        {items.map((it) => {
          const Icon = ICON[it.icon];
          const cur = isSideItemCurrent(pathname, ansicht, it);
          return collapsed ? (
            <Link key={it.href} href={it.href} aria-current={cur ? "page" : undefined} title={it.label} className={`${NAV_ROW} relative h-10 w-10 justify-center !px-0`}>
              <Icon />
              <span className="sr-only">{it.label}</span>
              {it.badge || it.count ? <span aria-hidden="true" className={`absolute right-1.5 top-1.5 h-2 w-2 rounded-full ${it.badge ? "bg-danger" : "bg-accent-500"}`} /> : null}
              {it.badge ? <span className="sr-only">{` (${it.badgeLabel ?? it.badge})`}</span> : null}
            </Link>
          ) : (
            <Link key={it.href} href={it.href} aria-current={cur ? "page" : undefined} className={NAV_ROW}>
              <Icon size={18} className="text-muted" />
              <span>{it.label}</span>
              <Counts it={it} />
            </Link>
          );
        })}
      </nav>

      {/* `relative` ist nötig: Die `sr-only`-Texte der Einträge sind absolut gesetzt. Ohne Bezug hier
          schneidet der Rollbereich sie nicht ab, sie verlängern die Seite, und die Leiste scrollt mit weg.
          Ohne Rollbalken, weil er Breite nähme und die Kacheln verschöbe; dass es weitergeht, zeigen die
          Ausläufe. Sie liegen in den Abständen darüber und darunter (-my-4), `scroll-pt/pb` hält
          Einträge mit Fokus davon frei. */}
      <div
        className={`relative -mx-1 -my-4 min-h-0 flex-1 scroll-pb-8 scroll-pt-4 overflow-y-auto overflow-x-hidden px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${collapsed ? "w-full" : ""}`}
        data-testid="sidebar-scroll"
      >
        <div aria-hidden="true" className="pointer-events-none sticky top-0 z-10 h-4 bg-gradient-to-b from-sidebar to-transparent" />
        {collapsed ? (
          <nav aria-label="Projekte" className="flex flex-col items-center gap-1.5">
            {projects
              // Wie im Baum: ausgeblendete und archivierte nur, wenn man gerade darin ist.
              .filter((p) => (!p.hidden && !p.archived) || p.pinned || current?.projectId === p.id)
              .map((p) => {
              const here = current?.projectId === p.id;
              return (
                <Link
                  key={p.id}
                  href={`/projekte/${p.slug}`}
                  title={p.name}
                  aria-current={here ? "page" : undefined}
                  className="relative rounded-lg p-0.5 ring-accent-500 aria-[current=page]:ring-2"
                  data-testid="sidebar-project"
                  data-slug={p.slug}
                >
                  <ProjectTile color={p.color} icon={p.icon} name={p.name} size="md" />
                  <span className="sr-only">
                    {p.name}
                    {p.archived ? " (archiviert)" : p.hidden ? " (ausgeblendet)" : ""}
                  </span>
                  {projectNew(p) && (
                    <span className="absolute -right-0.5 -top-0.5">
                      <NewDot />
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        ) : (
          <nav aria-label="Projekte">
            <ProjectTree projects={projects} current={current} projectNew={projectNew} topicNew={topicNew} idPrefix="leiste" />
          </nav>
        )}
        <div aria-hidden="true" className="pointer-events-none sticky bottom-0 z-10 h-8 bg-gradient-to-t from-sidebar to-transparent" />
      </div>

      <div className={`border-t border-line pt-3 ${collapsed ? "w-full flex justify-center" : ""}`}>
        <AccountMenu {...account} placement="up" compact={collapsed} />
      </div>
    </aside>
  );
}
