import Link from "next/link";
import type { ReactNode } from "react";

/** Fläche einer Zeilenliste — auch für Gruppen, die kein `<ul>` sein können (Tabelle, Radio-Gruppe). */
export const ROW_SURFACE = "rounded-xl border border-line bg-surface dark:border-transparent";

/**
 * Einheitliche Listenzeilen (docs/komponenten/oberflaeche.md): eine Fläche
 * mit Trennlinien, je Zeile Symbolkachel, Titel, graue Unterzeile und rechts
 * Aktion bzw. Meta. Genutzt für „Zuletzt geändert“, Projekt- und Topic-Liste
 * und die Einstellungszeilen der Projekt-Übersicht.
 */
export function RowList({
  children,
  className = "",
  testId,
  label,
  ordered = false,
  clip = true,
}: {
  children: ReactNode;
  className?: string;
  testId?: string;
  label?: string;
  /** `<ol>`: Die Reihenfolge zählt (Versionen, Commits). */
  ordered?: boolean;
  /** `false`, wenn ein aufklappendes Menü einer Zeile über die Liste hinausragen muss. */
  clip?: boolean;
}) {
  const List = ordered ? "ol" : "ul";
  return (
    <List aria-label={label} className={`divide-y divide-line ${clip ? "overflow-hidden" : ""} ${ROW_SURFACE} ${className}`} data-testid={testId}>
      {children}
    </List>
  );
}

/** Abschnitt mit kleiner, gesperrter Überschrift und optionaler Aktion rechts. */
export function Section({
  title,
  action,
  children,
  className = "",
  testId,
  id,
}: {
  title: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  testId?: string;
  id?: string;
}) {
  return (
    <section className={`flex min-w-0 flex-col gap-2.5 ${className}`} data-testid={testId} id={id}>
      <div className="flex min-h-6 flex-wrap items-center justify-between gap-2">
        <h2 className="section-label">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Symbolkachel links in einer Zeile (Art eines Inhalts, Projektfarbe …). */
export function RowIcon({ children, className = "" }: { children?: ReactNode; className?: string }) {
  return (
    <span aria-hidden="true" className={`flex h-[2.125rem] w-[2.125rem] shrink-0 items-center justify-center rounded-[9px] bg-surface-2 text-[0.6875rem] font-semibold text-ink/80 ${className}`}>
      {children}
    </span>
  );
}

type RowProps = {
  /** Links: Symbolkachel (z. B. `RowIcon` oder `ProjectTile`). */
  icon?: ReactNode;
  title: ReactNode;
  /** Ziel des Titels; die ganze Zeile wird dann anklickbar (Links in der Unterzeile bleiben eigene Ziele). */
  href?: string;
  /** Graue Unterzeile. */
  sub?: ReactNode;
  /** Unterzeile enthält eigene Links: Diese brauchen `relative z-10`, damit sie über dem Link der ganzen Zeile liegen. */
  subLinks?: boolean;
  /** Rechts: Aktion oder Meta (Zeit, Zähler). */
  aside?: ReactNode;
  /** Unter der Zeile (z. B. aufgeklappte Übersicht des Exports). */
  below?: ReactNode;
  className?: string;
  titleClassName?: string;
  testId?: string;
  data?: Record<`data-${string}`, string>;
};

export function Row({ icon, title, href, sub, subLinks = false, aside, below, className = "", titleClassName = "", testId, data }: RowProps) {
  return (
    <li className={`relative px-4 py-3 ${href ? "hover:bg-surface-2/60" : ""} ${className}`} data-testid={testId} {...data}>
      {/* Schmal rutscht die Aktion unter den Text, statt ihn zusammenzudrücken. */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-3.5 gap-y-2">
        {icon}
        <div className="flex min-w-[10rem] flex-1 basis-0 flex-col gap-0.5">
          {href ? (
            <Link href={href} className={`min-w-0 truncate text-[0.9375rem] font-medium text-ink after:absolute after:inset-0 after:content-[''] hover:underline ${titleClassName}`}>
              {title}
            </Link>
          ) : (
            <span className={`min-w-0 text-[0.9375rem] font-medium ${titleClassName}`}>{title}</span>
          )}
          {sub && <div className={`min-w-0 text-[0.8125rem] text-muted ${subLinks ? "[&_a]:relative [&_a]:z-10" : ""}`}>{sub}</div>}
        </div>
        {/* max-w-full: Eine lange Meldung neben dem Knopf (z. B. nach „Wiederherstellen“) bricht um, statt rechts aus der Karte zu laufen (Issue #121). */}
        {aside && <div className="relative z-10 ml-auto flex max-w-full shrink-0 items-center gap-2 text-[0.8125rem] text-muted">{aside}</div>}
      </div>
      {below && <div className="relative z-10 mt-3">{below}</div>}
    </li>
  );
}
