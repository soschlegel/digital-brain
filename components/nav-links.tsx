"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export type NavItem = { href: string; label: string };

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Hauptnavigation (oben, auf schmalen Bildschirmen umbrechend). */
export function NavLinks({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Hauptnavigation" className="flex flex-wrap gap-1">
      {items.map((it) => (
        <Link
          key={it.href}
          href={it.href}
          aria-current={isActive(pathname, it.href) ? "page" : undefined}
          className="rounded-md px-2.5 py-1.5 text-sm text-muted hover:bg-bg hover:text-ink aria-[current=page]:bg-accent-50 aria-[current=page]:text-accent-700"
        >
          {it.label}
        </Link>
      ))}
    </nav>
  );
}

/** Reiter einer Projekt- oder Topicseite. `exact` für die Übersicht. */
export function Tabs({ items }: { items: Array<NavItem & { exact?: boolean }> }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Bereiche" className="-mb-px flex gap-1 overflow-x-auto border-b border-line">
      {items.map((it) => {
        const active = it.exact ? pathname === it.href : isActive(pathname, it.href);
        return (
          <Link
            key={it.href}
            href={it.href}
            aria-current={active ? "page" : undefined}
            className="whitespace-nowrap border-b-2 border-transparent px-3 py-2 text-sm text-muted hover:text-ink aria-[current=page]:border-accent-600 aria-[current=page]:text-ink"
          >
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
}
