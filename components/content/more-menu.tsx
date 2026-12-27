import type { ChunkSourceType } from "@/lib/generated/prisma/client";

import { MenuDetails } from "@/components/menu-details";
import type { IndexStatusView } from "@/lib/rag/indexing";

import { IndexBadge, IndexPanel } from "./index-status";

/**
 * Hülle des Menüs „Mehr“: Knopf und Feld; darin Abschnitte (`MoreMenuSection`).
 *
 * Reihenfolge auf allen Detailseiten gleich (Entscheidung des Eigentümers,
 * Issue #157), je nachdem, was es dort gibt: Details/Suchindex, Öffentlich
 * teilen (bzw. `PublicShareOffHint`), Später wieder zeigen, Umbenennen (nur
 * Datei), Verschieben, Checkliste, Eingang, Archiv, Löschen.
 */
export function MoreMenu({ children }: { children: React.ReactNode }) {
  return (
    <MenuDetails
      testId="content-more"
      fitWindow
      summaryClassName="btn inline-flex items-center gap-1"
      summary={
        <>
          Mehr
          <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="m5 8 5 5 5-5" />
          </svg>
        </>
      }
      panelClassName="menu-panel-clear-nav absolute right-0 top-full z-30 mt-2 flex w-[min(24rem,calc(100vw-2rem))] flex-col divide-y divide-line rounded-lg border border-line bg-surface shadow-lg [&>*]:p-3"
    >
      {children}
    </MenuDetails>
  );
}

/**
 * Knopf „Mehr“ neben „Bearbeiten“/„Versionen“ einer Detailseite (Notiz,
 * Link, Datei): Suchindex mit „Neu indexieren“ und die übrigen Abschnitte
 * (`children`, Reihenfolge siehe `MoreMenu`). So beginnt die Seite mit dem Inhalt; selten
 * Gebrauchtes ist einen Klick entfernt (ohne JavaScript per `<details>`).
 *
 * `details`: Angaben, die am Handy aus dem Seitenkopf hierher wandern
 * (Rolle, Stand, Versionen) — nur schmal sichtbar, breit stehen sie im Kopf.
 */
export function ContentMoreMenu({
  status,
  sourceType,
  sourceId,
  canEdit,
  details,
  children,
}: {
  status: IndexStatusView;
  sourceType: ChunkSourceType;
  sourceId: string;
  canEdit: boolean;
  details?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <MoreMenu>
      <section aria-label={details ? "Details" : "Suchindex"} className="flex flex-col gap-2">
        {details && (
          <div className="flex flex-col gap-1 text-xs text-muted sm:hidden" data-testid="content-more-details">
            {details}
          </div>
        )}
        <IndexPanel status={status} sourceType={sourceType} sourceId={sourceId} canEdit={canEdit} />
      </section>
      {children}
    </MoreMenu>
  );
}

/**
 * Dezenter Hinweis neben den Knöpfen, solange der Index wartet oder
 * fehlgeschlagen ist — sonst steht der Status nur im Menü „Mehr“. Am Handy
 * nur bei einem Fehler: „wartet“ kostete dort Platz in der Knopfzeile und
 * erledigt sich von selbst.
 */
export function IndexHint({ status }: { status: IndexStatusView }) {
  if (status.state !== "PENDING" && status.state !== "FAILED") return null;
  return (
    <span className={`inline-flex items-center gap-1 text-xs text-muted ${status.state === "PENDING" ? "max-sm:hidden" : ""}`} data-testid="index-hint">
      <span className="sr-only">Suchindex:</span>
      <IndexBadge status={status} testId="index-hint-status" />
    </span>
  );
}

/** Abschnitt im Menü „Mehr“ (Überschrift klein, Inhalt darunter). */
export function MoreMenuSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}
