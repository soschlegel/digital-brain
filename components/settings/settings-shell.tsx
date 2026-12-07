"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { SearchIcon } from "@/components/shell/icons";
import { SETTINGS_GROUP_LABEL, currentSettingsHref, filterSettings, type SettingsEntry, type SettingsGroup } from "@/lib/preferences/settings-entries";

const ENTRY =
  "flex min-h-9 items-center rounded-lg px-2.5 text-sm text-ink/85 hover:bg-surface-2 hover:text-ink aria-[current=page]:bg-surface-2 aria-[current=page]:font-medium aria-[current=page]:text-ink max-md:min-h-12 max-md:text-base";

/**
 * Gruppierte Liste der Einstellungen mit „Einstellung suchen“. Die Suche
 * filtert nur im Browser (Bezeichnung und Stichworte); ohne JavaScript
 * bleibt die volle Liste stehen. Eine `nav` „Einstellungen“ — je Breite ist
 * genau eine Form sichtbar (Leiste, Liste am Handy oder Reiterzeile).
 */
function SettingsList({ entries, current, idPrefix }: { entries: SettingsEntry[]; current: string | null; idPrefix: string }) {
  const [query, setQuery] = useState("");
  const shown = filterSettings(entries, query);
  const groups = (Object.keys(SETTINGS_GROUP_LABEL) as SettingsGroup[]).filter((g) => shown.some((e) => e.group === g));
  const inputId = `${idPrefix}-suche`;
  return (
    <nav aria-label="Einstellungen" className="flex flex-col gap-1" data-testid="settings-nav">
      <div className="relative mb-1" role="search">
        <label htmlFor={inputId} className="sr-only">
          Einstellung suchen
        </label>
        <SearchIcon size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <input
          id={inputId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Einstellung suchen"
          autoComplete="off"
          className="input w-full pl-9 text-sm"
          aria-controls={`${idPrefix}-liste`}
          data-testid="settings-search"
        />
      </div>
      <div id={`${idPrefix}-liste`} className="flex flex-col gap-1">
        {groups.map((g) => (
          <div key={g} className="flex flex-col gap-0.5" data-testid="settings-group" data-group={g}>
            <h2 className="section-label px-2.5 pb-1 pt-3">{SETTINGS_GROUP_LABEL[g]}</h2>
            <ul className="flex flex-col gap-0.5">
              {shown
                .filter((e) => e.group === g)
                .map((e) => (
                  <li key={e.href}>
                    <Link href={e.href} aria-current={e.href === current ? "page" : undefined} className={`${ENTRY} ${e.indent ? "pl-6" : ""}`}>
                      {e.label}
                    </Link>
                  </li>
                ))}
            </ul>
          </div>
        ))}
        {shown.length === 0 && (
          <p className="px-2.5 py-2 text-sm text-muted" role="status" data-testid="settings-search-empty">
            Keine Einstellung gefunden.
          </p>
        )}
      </div>
    </nav>
  );
}

/** Mittlere Breiten: alle Einträge als wischbare Zeile; der aktuelle wird ins Bild geholt. */
function SettingsRow({ entries, current }: { entries: SettingsEntry[]; current: string | null }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = ref.current;
    const active = nav?.querySelector<HTMLElement>("[aria-current=page]");
    if (!nav || !active) return;
    const a = active.getBoundingClientRect();
    const n = nav.getBoundingClientRect();
    if (a.left < n.left || a.right > n.right) nav.scrollLeft += a.left - n.left - (n.width - a.width) / 2;
  }, [current]);
  return (
    <nav ref={ref} aria-label="Einstellungen" className="-mb-px hidden gap-1 overflow-x-auto border-b border-line [scrollbar-width:none] md:flex lg:hidden [&::-webkit-scrollbar]:hidden">
      {entries.map((e) => (
        <Link
          key={e.href}
          href={e.href}
          aria-current={e.href === current ? "page" : undefined}
          className="flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 border-transparent px-3 text-sm text-muted hover:text-ink aria-[current=page]:border-accent-600 aria-[current=page]:text-ink"
        >
          {e.label}
        </Link>
      ))}
    </nav>
  );
}

/**
 * Rahmen der Einstellungen und der Verwaltung (docs/komponenten/oberflaeche.md#einstellungen):
 * - ab `lg` links die gruppierte Leiste mit Suchfeld, rechts die Seite,
 * - `md` bis `lg` eine wischbare Zeile über der Seite,
 * - am Handy erst die gruppierte Liste (`/einstellungen`), dann die gewählte
 *   Seite mit „← Einstellungen“ (wie die Ebenen der Notizen-Ansicht).
 * Alles serverseitig richtig gerendert (die Adresse ist bekannt), ohne
 * JavaScript bedienbar.
 */
export function SettingsShell({ entries, children }: { entries: SettingsEntry[]; children: ReactNode }) {
  const pathname = usePathname();
  const index = pathname === "/einstellungen";
  const current = currentSettingsHref(pathname, entries);
  return (
    <div className="flex gap-8" data-testid="settings-shell">
      <aside className="hidden w-60 shrink-0 lg:block">
        <div className="sticky top-6">
          <SettingsList entries={entries} current={current} idPrefix="einst-leiste" />
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col gap-6">
        {index ? (
          <div className="md:hidden" data-testid="settings-mobile-list">
            <h1 className="mb-2 text-xl font-semibold">Einstellungen</h1>
            <SettingsList entries={entries} current={null} idPrefix="einst-liste" />
          </div>
        ) : (
          <Link href="/einstellungen" className="btn self-start md:hidden" data-testid="settings-back">
            ← Einstellungen
          </Link>
        )}
        <SettingsRow entries={entries.filter((e) => !e.anchor)} current={current} />
        <div className={`min-w-0 ${index ? "max-md:hidden" : ""}`}>{children}</div>
      </div>
    </div>
  );
}
