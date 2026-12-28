"use client";

import { Badge } from "@/components/ui/badge";
import { RowList } from "@/components/ui/rows";
import type { DiagramKind } from "@/lib/generated/prisma/browser";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition, type ReactNode } from "react";

import { restoreDiagramVersionAction } from "./actions";
import { MermaidEditor } from "./mermaid-editor";

// Excalidraw (samt CSS) nur laden, wenn es gebraucht wird — und nie auf dem Server.
const ExcalidrawEditor = dynamic(async () => (await import("./excalidraw-editor")).ExcalidrawEditor, {
  ssr: false,
  loading: () => <p className="muted">Editor wird geladen…</p>,
});

type VersionRow = { version: number; title: string; createdAt: string; updatedAt: string; autosave: boolean; author: string | null };

const dateFmt = new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "medium", timeZone: "Europe/Berlin" });

/**
 * Editor und Versionsliste einer Grafik. Zeigt entweder den aktuellen Stand
 * (bearbeitbar ab EDITOR) oder eine ältere Version (nur lesen, mit
 * „Wiederherstellen“). Die Versionsliste kommt aus
 * GET /api/grafiken/<id>/versionen und wird nach jedem Speichern neu geladen.
 */
export function DiagramWorkspace({
  diagramId,
  title,
  kind,
  content,
  currentVersion,
  canEdit,
  hasPreview,
  viewing,
  detailPath,
  restoredVersion,
  notice,
}: {
  diagramId: string;
  title: string;
  kind: DiagramKind;
  /** Inhalt des angezeigten Stands (aktuell oder `viewing`). */
  content: string;
  currentVersion: number;
  canEdit: boolean;
  /** Der aktuelle Stand hat ein gespeichertes Vorschaubild (Excalidraw). */
  hasPreview: boolean;
  /** Gesetzt = ältere Version wird angesehen. */
  viewing: { version: number; createdAt: string; author: string | null } | null;
  detailPath: string;
  restoredVersion: number | null;
  /** Hinweis am Editor (öffentlich geteiltes Topic); bei einer älteren Version an „Wiederherstellen“. */
  notice?: ReactNode;
}) {
  const router = useRouter();
  const [savedLatest, setLatest] = useState(currentVersion);
  // Neuer Stand von anderswo (Live-Aktualisierung der Seite) → Versionsliste neu laden.
  const latest = Math.max(savedLatest, currentVersion);
  const [versions, setVersions] = useState<VersionRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/grafiken/${encodeURIComponent(diagramId)}/versionen`, { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json()) as { versions?: VersionRow[]; error?: string };
        if (cancelled) return;
        if (!res.ok || !data.versions) setLoadError(data.error ?? "Versionen konnten nicht geladen werden.");
        else {
          setVersions(data.versions);
          setLoadError(null);
        }
      })
      .catch(() => !cancelled && setLoadError("Versionen konnten nicht geladen werden."));
    return () => {
      cancelled = true;
    };
  }, [diagramId, latest]);

  const onSaved = useCallback((v: number) => setLatest(v), []);

  const restore = (version: number) => {
    if (!window.confirm(`Version ${version} wiederherstellen? Sie wird als neue Version gespeichert.`)) return;
    setRestoreError(null);
    startTransition(async () => {
      const res = await restoreDiagramVersionAction(diagramId, version);
      if (!res.ok) {
        setRestoreError(res.error ?? "Wiederherstellen fehlgeschlagen.");
        return;
      }
      router.replace(`${detailPath}?wiederhergestellt=${encodeURIComponent(res.message ?? "")}`);
      router.refresh();
    });
  };

  const readOnly = !canEdit || viewing !== null;

  return (
    <div className="flex flex-col gap-4">
      {viewing && (
        <div className="card flex flex-wrap items-center gap-3 border-accent-500" data-testid="version-banner">
          <span className="text-sm">
            Ältere Version {viewing.version} vom {dateFmt.format(new Date(viewing.createdAt))}
            {viewing.author ? ` (${viewing.author})` : ""} — nur lesen.
          </span>
          <Link href={detailPath} className="btn">
            Zur aktuellen Version
          </Link>
          {canEdit && (
            <button type="button" className="btn-primary" disabled={pending} onClick={() => restore(viewing.version)}>
              Diese Version wiederherstellen
            </button>
          )}
        </div>
      )}
      {viewing && notice}
      {restoredVersion !== null && !viewing && (
        <p role="status" className="text-sm text-muted" data-testid="restored-message">
          Wiederhergestellt als Version {restoredVersion}.
        </p>
      )}
      {restoreError && (
        <p role="alert" className="text-sm text-danger">
          {restoreError}
        </p>
      )}

      {kind === "MERMAID" ? (
        <MermaidEditor diagramId={diagramId} title={title} initialContent={content} version={currentVersion} readOnly={readOnly} onSaved={onSaved} notice={viewing ? null : notice} />
      ) : (
        <ExcalidrawEditor
          diagramId={diagramId}
          title={title}
          initialContent={content}
          version={currentVersion}
          readOnly={readOnly}
          hasPreview={hasPreview}
          onSaved={onSaved}
          notice={viewing ? null : notice}
        />
      )}

      <section className="flex flex-col gap-2" aria-labelledby="versions-heading">
        <h2 id="versions-heading" className="text-lg font-semibold">
          Versionen
        </h2>
        {loadError && <p className="text-sm text-danger">{loadError}</p>}
        {!versions && !loadError && <p className="muted">Wird geladen…</p>}
        {versions && (
          <RowList ordered className="text-sm" testId="version-list">
            {versions.map((v) => {
              const isLatest = v.version === versions[0]?.version;
              const isViewed = viewing ? v.version === viewing.version : isLatest;
              return (
                <li key={v.version} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5" data-testid={`version-${v.version}`}>
                  <span className="font-medium">Version {v.version}</span>
                  <span className="text-muted">{dateFmt.format(new Date(v.updatedAt))}</span>
                  <span className="text-muted">{v.author ?? "unbekannt"}</span>
                  {v.autosave && (
                    <Badge tone="outline" size="sm" title="Automatisch gespeichert; weitere automatische Stände innerhalb von 10 Minuten ersetzen diese Version.">
                      automatisch
                    </Badge>
                  )}
                  {isLatest && <Badge tone="accent" size="sm">aktuell</Badge>}
                  <span className="ml-auto flex gap-2">
                    {!isViewed && (
                      <Link href={isLatest ? detailPath : `${detailPath}?version=${v.version}`} className="link">
                        Ansehen
                      </Link>
                    )}
                    {canEdit && !isLatest && (
                      <button type="button" className="link" disabled={pending} onClick={() => restore(v.version)}>
                        Wiederherstellen
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
          </RowList>
        )}
      </section>
    </div>
  );
}
