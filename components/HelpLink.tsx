import Link from "next/link";

import { HELP_LINKS, type HelpLinkKey } from "@/lib/help/links";

/**
 * Kontexthilfe: kleiner, dezenter Link zur passenden Stelle der
 * Anwender-Hilfe (/hilfe/…). Standardtext „Wie funktioniert das?“; mit
 * `compact` nur ein „?“ im Kreis — der Text steht dann für Screenreader und
 * als Tooltip da. Ziele stehen in lib/help/links.ts (dort per Test gegen
 * docs/anwender/ geprüft).
 *
 * Der zugängliche Name enthält bewusst keine Wörter wie „Notizen“ oder
 * „Suche“, damit er sich nicht mit den Navigationspunkten der Seite
 * überschneidet.
 */
export function HelpLink({
  to,
  label = "Wie funktioniert das?",
  compact = false,
  className = "",
}: {
  to: HelpLinkKey;
  label?: string;
  compact?: boolean;
  className?: string;
}) {
  const href = HELP_LINKS[to];
  if (compact) {
    return (
      <Link
        href={href}
        title={label}
        data-testid="help-link"
        className={`group/help inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-accent-700 max-md:h-11 max-md:w-11 ${className}`}
      >
        {/* Der Kreis bleibt klein, nur die Trefferfläche wächst am Handy auf 44 px. */}
        <span aria-hidden className="inline-flex h-6 w-6 items-center justify-center rounded-full ring-1 ring-line group-hover/help:bg-bg">
          ?
        </span>
        <span className="sr-only">{label}</span>
      </Link>
    );
  }
  return (
    <Link href={href} data-testid="help-link" className={`inline-flex shrink-0 items-center gap-1 text-sm text-accent-700 hover:underline max-md:min-h-11 ${className}`}>
      <span aria-hidden className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-semibold ring-1 ring-current">
        ?
      </span>
      {label}
    </Link>
  );
}
