import Link from "next/link";

import { pageRange, type ListPage } from "@/lib/pages";

/**
 * Seitenleiste unter einer geblätterten Liste: „‹ Zurück · Seite 2 von 7 ·
 * Weiter ›“ (docs/komponenten/oberflaeche.md, Abschnitt „Listen blättern“).
 * Links statt Knöpfe: geht ohne JavaScript, und die Seite steht in der
 * Adresse. Erscheint nur, wenn es mehr als eine Seite gibt.
 */
export function Pager({
  page: p,
  href,
  compact = false,
  plain = false,
}: {
  page: Pick<ListPage<unknown>, "items" | "total" | "page" | "pages" | "size">;
  /** Adresse einer Seite — mit allen übrigen Filtern der Ansicht. */
  href: (page: number) => string;
  /** Schmale Spalte: nur die Pfeile zeigen, die Wörter bleiben für Vorleseprogramme. */
  compact?: boolean;
  /** Gewöhnliche `<a>` statt next/link: Auf öffentlichen Seiten wird nichts vorab geladen (zählte als Abruf). */
  plain?: boolean;
}) {
  if (p.pages <= 1) return null;
  const { from, to } = pageRange(p);
  const A = plain ? "a" : Link;
  const word = compact ? "sr-only" : "";
  // `.btn` ist am Handy 44 px hoch (app/globals.css); mit bloßem Pfeil auch so breit.
  const btn = `btn shrink-0 ${compact ? "min-w-11" : ""}`;
  return (
    <nav aria-label="Seiten" className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-sm" data-testid="pager">
      <span>
        {p.page > 1 && (
          <A href={href(p.page - 1)} className={btn} rel="prev" data-testid="pager-prev">
            <span aria-hidden="true">‹</span>
            <span className={word}>Zurück</span>
          </A>
        )}
      </span>
      <span className="text-center text-muted">
        <span className="block font-medium text-ink" data-testid="pager-current">
          Seite {p.page} von {p.pages}
        </span>
        <span className="block text-xs" data-testid="pager-range">
          {from}–{to} von {p.total}
        </span>
      </span>
      <span className="text-right">
        {p.page < p.pages && (
          <A href={href(p.page + 1)} className={btn} rel="next" data-testid="pager-next">
            <span className={word}>Weiter</span>
            <span aria-hidden="true">›</span>
          </A>
        )}
      </span>
    </nav>
  );
}
