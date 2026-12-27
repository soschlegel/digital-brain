/**
 * Etikett „Öffentlich geteilt“ an Notiz, Link, Datei, Grafik und Topic — für
 * ALLE, die den Inhalt lesen dürfen (sie sollen wissen, dass er draußen lesbar
 * ist), mit Ablauf. Ist nur das Topic geteilt, sagt das ein eigenes Etikett am
 * Inhalt.
 * Dazu der Abschnitt im Menü „Mehr“ für die, die teilen bzw. verwalten
 * dürfen. Unsichtbar, solange die Funktion ausgeschaltet ist (`badge` null).
 */
import Link from "next/link";

import { MoreMenuSection } from "@/components/content/more-menu";
import { formatDateTime } from "@/components/labels";
import { GlobeIcon } from "@/components/shell/icons";
import { Badge, badgeClass } from "@/components/ui/badge";
import { sharePageHref } from "@/lib/shares/kinds";
import type { PublicShareKind, ShareBadge } from "@/lib/shares/service";

/** Beide Etiketten einer Detailseite: eigener Link und „über das Topic“. */
export function PublicShareBadge({ badge, kind, id }: { badge: ShareBadge | null; kind: PublicShareKind; id: string }) {
  if (!badge || (badge.count === 0 && !badge.viaTopic)) return null;
  return (
    <span className="inline-flex max-w-full flex-wrap gap-1.5">
      <OwnShareBadge badge={badge} kind={kind} id={id} />
      {badge.viaTopic && (
        <Badge tone="accent" data-testid="public-share-via-topic" title="Das ganze Topic ist öffentlich geteilt — auch dieser Inhalt ist über dessen Link ohne Anmeldung lesbar.">
          <GlobeIcon /> Topic öffentlich geteilt
        </Badge>
      )}
    </span>
  );
}

function OwnShareBadge({ badge, kind, id }: { badge: ShareBadge; kind: PublicShareKind; id: string }) {
  if (badge.count === 0) return null;
  const text = `Öffentlich geteilt · ${badge.until ? `bis ${formatDateTime(badge.until)}` : "ohne Ablauf"}${badge.count > 1 ? ` · ${badge.count} Links` : ""}`;
  if (offersSharing(badge)) {
    return (
      <Link href={sharePageHref(kind, id)} className={badgeClass({ tone: "accent", link: true })} data-testid="public-share-badge" title="Öffentliche Links verwalten">
        <GlobeIcon /> {text}
      </Link>
    );
  }
  return (
    <Badge tone="accent" data-testid="public-share-badge">
      <GlobeIcon /> {text}
    </Badge>
  );
}

export function PublicShareMenuSection({ badge, kind, id }: { badge: ShareBadge | null; kind: PublicShareKind; id: string }) {
  if (!badge || !offersSharing(badge)) return null;
  return (
    <MoreMenuSection title="Öffentlich teilen">
      <p className="text-xs text-muted">Adresse für Menschen ohne Konto — nur lesen, optional mit Passwort und Ablauf.</p>
      <Link href={sharePageHref(kind, id)} className="btn self-start" data-testid="public-share-open">
        {badge.canShare ? "Öffentlich teilen …" : "Öffentliche Links verwalten …"}
      </Link>
    </MoreMenuSection>
  );
}

/** Darf hier jemand teilen oder vorhandene Links verwalten — gibt es also einen Weg zur Teilen-Seite? */
export function offersSharing(badge: ShareBadge): boolean {
  return badge.canShare || badge.manageable.length > 0;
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