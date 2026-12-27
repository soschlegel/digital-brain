/**
 * „Später wieder zeigen“ an Notiz, Link und Datei (docs/komponenten/wiedervorlage.md):
 * Abschnitt im Menü „Mehr“, dezentes Etikett am Eintrag und in den Listen. Die Seite hat das
 * Leserecht schon geprüft; die Actions prüfen es erneut (lib/access).
 * Leserecht genügt — auch im archivierten Projekt.
 */
import { clearResurfaceAction, setResurfaceAction } from "@/app/(app)/resurface-actions";
import { ActionForm } from "@/components/action-form";
import { HelpLink } from "@/components/HelpLink";
import { MoreMenuSection } from "@/components/content/more-menu";
import { Badge } from "@/components/ui/badge";
import { zonedDate } from "@/lib/dates/zone";
import type { ResurfaceSourceType, ResurfaceView } from "@/lib/resurface/service";
import { listLabel } from "@/lib/resurface/when";

import { ResurfaceForm } from "./resurface-form";

/** Abschnitt im Menü „Mehr“. */
export function ResurfaceMenuSection({ type, id, current }: { type: ResurfaceSourceType; id: string; current: ResurfaceView | null }) {
  return (
    <MoreMenuSection title="Später wieder zeigen">
      <p className="text-xs text-muted" data-testid="resurface-explain">
        {current
          ? current.due
            ? "Steht gerade auf deiner Übersicht unter „Wieder da“. Neuer Tag:"
            : `Kommt am ${current.label} auf deine Übersicht. Neuer Tag:`
          : "Nur für dich: An dem Tag erscheint der Eintrag auf deiner Übersicht unter „Wieder da“. Keine Aufgabe, nie überfällig."}{" "}
        <HelpLink to="wiedervorlage" label="Mehr dazu" className="text-xs" />
      </p>
      <ResurfaceForm action={setResurfaceAction.bind(null, type, id)} notify={current?.notify ?? false} />
    </MoreMenuSection>
  );
}

/** Kleines Etikett „ab 1.3.“ in Listenzeilen — nur die eigene Wiedervorlage (`myResurfaceOfSources`). */
export function ResurfaceListBadge({ current, className = "" }: { current: ResurfaceView | undefined; className?: string }) {
  if (!current) return null;
  return (
    <Badge
      size="sm"
      className={className}
      title={current.due ? "Steht auf deiner Übersicht unter „Wieder da“ (nur für dich)" : `Später wieder zeigen: kommt am ${current.label} auf deine Übersicht (nur für dich)`}
      data-testid="resurface-list-badge"
    >
      {!current.due && <span className="sr-only">wieder </span>}
      {listLabel(current.showFrom, zonedDate(new Date()))}
    </Badge>
  );
}

/**
 * Etikett „Wieder ab 1.2.2027“ mit Ändern (klappt das Formular auf) und
 * Entfernen. Nur wenn eine eigene Wiedervorlage besteht.
 */
export function ResurfaceBadge({ type, id, current }: { type: ResurfaceSourceType; id: string; current: ResurfaceView | null }) {
  if (!current) return null;
  return (
    <details className="group min-w-0 text-xs text-muted" data-testid="resurface-badge">
      <summary className="flex min-h-8 min-w-0 cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 [&::-webkit-details-marker]:hidden">
        <Badge data-testid="resurface-label">
          <svg viewBox="0 0 20 20" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M4 10a6 6 0 1 0 2-4.5M4 3v3h3" />
          </svg>
          {current.due ? `Wieder da seit ${current.label}` : `Wieder ab ${current.label}`}
          {current.notify && <span className="sr-only"> (mit Mitteilung)</span>}
        </Badge>
        <span className="link group-open:hidden">Ändern</span>
        <span className="link hidden group-open:inline">Schließen</span>
      </summary>
      <div className="mt-2 flex max-w-xl flex-col gap-3 rounded-lg border border-line bg-surface p-3 text-ink">
        <ResurfaceForm action={setResurfaceAction.bind(null, type, id)} notify={current.notify} testId="resurface-change-form" />
        <ActionForm action={clearResurfaceAction.bind(null, type, id, false)} submitLabel="Wiedervorlage entfernen" submitClassName="btn" className="flex flex-col">
          {null}
        </ActionForm>
      </div>
    </details>
  );
}
