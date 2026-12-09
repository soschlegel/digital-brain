import type { ChunkSourceType } from "@/lib/generated/prisma/client";

import { reindexAction } from "@/app/(app)/projekte/content-actions";
import { ActionForm } from "@/components/action-form";
import { formatDateTime } from "@/components/labels";
import { INDEX_STATE_LABEL, type IndexStatusView } from "@/lib/rag/indexing";

import { AutoRefresh } from "./auto-refresh";

const TONE: Record<IndexStatusView["state"], string> = {
  NONE: "border-line text-muted",
  PENDING: "border-accent-500/40 text-accent-700",
  INDEXED: "border-line text-muted",
  UNSUPPORTED: "border-line text-muted",
  FAILED: "border-danger/40 text-danger",
};

/** Kleines Abzeichen „wartet / indexiert / nicht indexierbar / Fehler“. */
export function IndexBadge({ status, testId = "index-status" }: { status: IndexStatusView; testId?: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs ${TONE[status.state]}`}
      title={status.message ?? undefined}
      data-testid={testId}
      data-state={status.state}
    >
      {INDEX_STATE_LABEL[status.state]}
    </span>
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
      <AutoRefresh active={status.state === "PENDING"} />
    </div>
  );
}
