import type { ChunkSourceType } from "@/lib/generated/prisma/client";

import { reindexAction } from "@/app/(app)/projekte/content-actions";
import { ActionForm } from "@/components/action-form";
import { formatDateTime } from "@/components/labels";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import type { IndexStatusView } from "@/lib/rag/indexing";

import { AutoRefresh } from "./auto-refresh";

const TONE: Record<IndexStatusView["state"], BadgeTone> = {
  NONE: "outline",
  // Vorübergehend und ohne Handlungsbedarf: ruhig, auch wenn es in jeder Zeile steht.
  PENDING: "outline",
  INDEXED: "outline",
  UNSUPPORTED: "outline",
  FAILED: "danger",
};

/**
 * Beschriftung für Anwender. Bewusst nicht `INDEX_STATE_LABEL` aus
 * lib/rag/indexing: Das bleibt für MCP und Technik („wartet“, „indexiert“),
 * hier soll ohne Fachwort stehen, was es für die Suche bedeutet.
 */
export const INDEX_STATE_TEXT: Record<IndexStatusView["state"], string> = {
  NONE: "noch nicht durchsuchbar",
  PENDING: "wird für die Suche vorbereitet",
  INDEXED: "durchsuchbar",
  UNSUPPORTED: "nicht durchsuchbar",
  FAILED: "Fehler",
};

/**
 * Kleines Abzeichen zum Stand der Suche. `quiet` (Listen): Ist alles fertig,
 * steht nichts da — der Normalfall braucht keinen Hinweis. Das leere,
 * verborgene Element trägt dann nur noch den Zustand (`data-state`), auf den
 * die E2E-Tests warten.
 */
export function IndexBadge({ status, testId = "index-status", quiet = false }: { status: IndexStatusView; testId?: string; quiet?: boolean }) {
  if (quiet && status.state === "INDEXED") return <span hidden data-testid={testId} data-state={status.state} />;
  return (
    <Badge
      tone={TONE[status.state]}
      size={quiet ? "sm" : "md"}
      title={status.message ?? undefined}
      data-testid={testId}
      data-state={status.state}
    >
      {INDEX_STATE_TEXT[status.state]}
    </Badge>
  );
}

/** Indexstatus mit Details und „Neu indexieren“ (für Detailseiten). */
export function IndexPanel({
  status,
  sourceType,
  sourceId,
  canEdit,
}: {
  status: IndexStatusView;
  sourceType: ChunkSourceType;
  sourceId: string;
  canEdit: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted">Suchindex:</span>
      <IndexBadge status={status} />
      {status.state === "INDEXED" && (
        <span className="text-xs text-muted">
          {status.chunkCount} Abschnitt{status.chunkCount === 1 ? "" : "e"}, {formatDateTime(status.indexedAt)}
        </span>
      )}
      {status.message && <span className="text-xs text-muted">{status.message}</span>}
      {canEdit && (
        <ActionForm action={reindexAction.bind(null, sourceType, sourceId)} submitLabel="Neu indexieren" submitClassName="btn" className="inline-flex">
          {null}
        </ActionForm>
      )}
      <AutoRefresh active={status.state === "PENDING"} sourceId={sourceId} />
    </div>
  );
}
