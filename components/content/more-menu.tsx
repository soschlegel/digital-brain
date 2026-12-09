import type { ChunkSourceType } from "@/lib/generated/prisma/client";

import { MenuDetails } from "@/components/menu-details";
import type { IndexStatusView } from "@/lib/rag/indexing";

import { IndexBadge, IndexPanel } from "./index-status";

/**
 * Knopf „Mehr“ neben „Bearbeiten“/„Versionen“ einer Detailseite (Notiz,
 * Link): Suchindex mit „Neu indexieren“ und, wer darf, Verschieben und
 * Löschen (`children`). So beginnt die Seite mit dem Inhalt; selten
 * Gebrauchtes ist einen Klick entfernt (ohne JavaScript per `<details>`).
 */
export function ContentMoreMenu({
  status,
  sourceType,
  sourceId,
  canEdit,
  children,
}: {
  status: IndexStatusView;
  sourceType: ChunkSourceType;
  sourceId: string;
  canEdit: boolean;
  children?: React.ReactNode;
}) {
  return (
    <MenuDetails
      testId="content-more"
      summaryClassName="btn inline-flex items-center gap-1"
      summary={
        <>
          Mehr
          <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="m5 8 5 5 5-5" />
          </svg>
        </>
      }
      panelClassName="absolute right-0 top-full z-30 mt-2 flex w-[min(24rem,calc(100vw-2rem))] flex-col divide-y divide-line rounded-lg border border-line bg-surface shadow-lg [&>*]:p-3"
    >
      <section aria-label="Suchindex">
        <IndexPanel status={status} sourceType={sourceType} sourceId={sourceId} canEdit={canEdit} />
      </section>
      {children}
    </MenuDetails>
  );
}

/**
 * Dezenter Hinweis neben den Knöpfen, solange der Index wartet oder
 * fehlgeschlagen ist — sonst steht der Status nur im Menü „Mehr“.
 */
export function IndexHint({ status }: { status: IndexStatusView }) {
  if (status.state !== "PENDING" && status.state !== "FAILED") return null;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted" data-testid="index-hint">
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
