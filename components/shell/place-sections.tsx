"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useRef } from "react";

import { isActive } from "../nav-links";
import { EDITOR_HIDE } from "../role-tag";

export type SectionItem = {
  href: string;
  label: string;
  /** Nur genau diese Adresse ist aktuell (Übersicht). */
  exact?: boolean;
  /** Zahl rechts (z. B. Notizen, offene Aufgaben); fehlt/0 = keine. */
  count?: number;
  countLabel?: string;
  testId?: string;
};

function current(pathname: string, it: SectionItem): boolean {
  return it.exact ? pathname === it.href : isActive(pathname, it.href);
}

/**
 * Zahl am Abschnitt: sichtbar als Ziffer; Screenreader hören sie als
 * Beschreibung (`aria-describedby` auf einen versteckten Text neben dem
 * Link), damit der Name des Links kurz und eindeutig bleibt („Notizen“).
 */
function Count({ it }: { it: SectionItem }) {
  if (!it.count) return null;
  return (
    <span aria-hidden="true" className="ml-auto pl-3 text-xs text-muted" data-testid="section-count">
      {it.count > 999 ? "999+" : it.count}
    </span>
  );
}

const SIDE =
  "flex min-h-9 items-center rounded-lg px-2.5 text-sm text-ink/85 hover:bg-surface-2 hover:text-ink aria-[current=page]:bg-surface-2 aria-[current=page]:font-medium aria-[current=page]:text-ink";
const TAB =
  "flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 border-transparent px-3 text-sm text-muted hover:text-ink aria-[current=page]:border-accent-600 aria-[current=page]:text-ink";

/**
 * Abschnitte eines Projekts bzw. Topics (docs/komponenten/projekte-topics.md):
 * breit (ab xl) eine Leiste links in zwei Gruppen „Inhalt“ und
 * „Einstellungen“, darunter eine wischbare Reiterzeile — dort stehen die
 * Einstellungen hinter einem Eintrag „Einstellungen“, und auf einer
 * Einstellungsseite folgt eine zweite Zeile mit deren Unterseiten. Beide
 * Formen heißen „Bereiche“; sichtbar ist je Breite genau eine.
 */
export function PlaceSections({ content, settings }: { content: SectionItem[]; settings: SectionItem[] }) {
  const pathname = usePathname();
  const rowRef = useRef<HTMLDivElement>(null);
  const inSettings = settings.some((s) => current(pathname, s));

  // Schmal: den aktuellen Reiter ins Bild holen.
  useEffect(() => {
    for (const nav of rowRef.current?.querySelectorAll<HTMLElement>("[data-scroll-row]") ?? []) {
      const active = nav.querySelector<HTMLElement>("[aria-current=page]");
      if (!active) continue;
      const a = active.getBoundingClientRect();
      const n = nav.getBoundingClientRect();
      if (a.left < n.left || a.right > n.right) nav.scrollLeft += a.left - n.left - (n.width - a.width) / 2;
    }
  }, [pathname]);

  return (
    <>
      <nav aria-label="Bereiche" className="sticky top-4 hidden w-52 shrink-0 flex-col gap-4 self-start xl:flex" data-testid="place-sections">
        <div className="flex flex-col gap-0.5">
          <h2 className="section-label px-2.5 pb-1">Inhalt</h2>
          {content.map((it) => {
            const descId = `${it.testId ?? it.label}-anzahl`;
            return (
              <Fragment key={it.href}>
                <Link
                  href={it.href}
                  aria-current={current(pathname, it) ? "page" : undefined}
                  aria-describedby={it.count ? descId : undefined}
                  className={SIDE}
                  data-testid={it.testId}
                >
                  {it.label}
                  <Count it={it} />
                </Link>
                {/* Beschreibung außerhalb des Links: der Name bleibt „Notizen“. */}
                {it.count ? (
                  <span id={descId} hidden>
                    {it.countLabel ?? String(it.count)}
                  </span>
                ) : null}
              </Fragment>
            );
          })}
        </div>
        {settings.length > 0 && (
          <div className="flex flex-col gap-0.5" data-testid="place-settings-group">
            <h2 className="section-label px-2.5 pb-1">Einstellungen</h2>
            {settings.map((it) => (
              <Link key={it.href} href={it.href} aria-current={current(pathname, it) ? "page" : undefined} className={SIDE} data-testid={it.testId}>
                {it.label}
              </Link>
            ))}
          </div>
        )}
      </nav>

      <div ref={rowRef} className={`flex flex-col xl:hidden ${EDITOR_HIDE}`}>
        <nav
          aria-label="Bereiche"
          data-scroll-row
          className="-mb-px flex gap-1 overflow-x-auto border-b border-line [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          data-testid="place-sections-row"
        >
          {content.map((it) => (
            <Link key={it.href} href={it.href} aria-current={current(pathname, it) ? "page" : undefined} className={TAB}>
              {it.label}
            </Link>
          ))}
          {settings.length > 0 && (
            <Link href={settings[0].href} aria-current={inSettings ? "page" : undefined} className={`${TAB} ml-auto`} data-testid="place-settings-tab">
              Einstellungen
            </Link>
          )}
        </nav>
        {inSettings && settings.length > 1 && (
          <nav aria-label="Einstellungen" data-scroll-row className="flex gap-1 overflow-x-auto pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {settings.map((it) => (
              <Link
                key={it.href}
                href={it.href}
                aria-current={current(pathname, it) ? "page" : undefined}
                className="flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full px-3 text-sm text-muted hover:text-ink aria-[current=page]:bg-surface-2 aria-[current=page]:text-ink"
              >
                {it.label}
              </Link>
            ))}
          </nav>
        )}
      </div>
    </>
  );
}
