/**
 * Etikett „Öffentlich geteilt“ an Notiz und Link — für ALLE, die den Inhalt
 * lesen dürfen (sie sollen wissen, dass er draußen lesbar ist), mit Ablauf.
 * Dazu der Abschnitt im Menü „Mehr“ für die, die teilen bzw. verwalten
 * dürfen. Unsichtbar, solange die Funktion ausgeschaltet ist (`badge` null).
 */
import Link from "next/link";

import { MoreMenuSection } from "@/components/content/more-menu";
import { formatDateTime } from "@/components/labels";
import type { ShareBadge } from "@/lib/shares/service";

export function sharePageHref(kind: "NOTE" | "BOOKMARK", id: string): string {
  return `/oeffentlich-teilen/${kind === "NOTE" ? "notiz" : "link"}/${encodeURIComponent(id)}`;
}

export function PublicShareBadge({ badge, kind, id }: { badge: ShareBadge | null; kind: "NOTE" | "BOOKMARK"; id: string }) {
  if (!badge || badge.count === 0) return null;
  const text = `Öffentlich geteilt · ${badge.until ? `bis ${formatDateTime(badge.until)}` : "ohne Ablauf"}${badge.count > 1 ? ` · ${badge.count} Links` : ""}`;
  const cls = "inline-flex items-center gap-1 rounded-full border border-accent-500 px-2 py-0.5 text-xs";
  if (badge.canShare || badge.manageable.length > 0) {
    return (
      <Link href={sharePageHref(kind, id)} className={`${cls} hover:bg-accent-50`} data-testid="public-share-badge" title="Öffentliche Links verwalten">
        🌐 {text}
      </Link>
    );
  }
  return (
    <span className={cls} data-testid="public-share-badge">
      🌐 {text}
    </span>
  );
}

export function PublicShareMenuSection({ badge, kind, id }: { badge: ShareBadge | null; kind: "NOTE" | "BOOKMARK"; id: string }) {
  if (!badge || (!badge.canShare && badge.manageable.length === 0)) return null;
  return (
    <MoreMenuSection title="Öffentlich teilen">
      <p className="text-xs text-muted">Adresse für Menschen ohne Konto — nur lesen, optional mit Passwort und Ablauf.</p>
      <Link href={sharePageHref(kind, id)} className="btn self-start" data-testid="public-share-open">
        {badge.canShare ? "Öffentlich teilen …" : "Öffentliche Links verwalten …"}
      </Link>
    </MoreMenuSection>
  );
}

/** Hinweis für Admins im Menü „Mehr“, solange die Funktion instanzweit aus ist (sonst fehlt der Punkt ohne Erklärung). */
export function PublicShareOffHint({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <MoreMenuSection title="Öffentlich teilen">
      <p className="text-xs text-muted" data-testid="public-share-off-hint">
        Öffentlich teilen ist ausgeschaltet.{" "}
        <Link href="/verwaltung#oeffentliche-links" className="link">
          Einstellung in der Administration
        </Link>
      </p>
    </MoreMenuSection>
  );
}