"use client";

import { useEffect, useState } from "react";

import { previewFor } from "./excalidraw-preview";

type State = { kind: "loading" } | { kind: "ready"; url: string } | { kind: "empty" } | { kind: "error" };

/**
 * Vorschau einer Excalidraw-Zeichnung in der Übersicht: das gespeicherte PNG
 * oder — wenn es fehlt — im Browser gezeichnet (siehe excalidraw-preview.ts).
 * Mit Schreibrecht wird die nachgeholte Vorschau gespeichert, sonst nur
 * angezeigt.
 */
export function ExcalidrawThumb({
  diagramId,
  version,
  title,
  hasPreview,
  canEdit,
}: {
  diagramId: string;
  version: number;
  title: string;
  hasPreview: boolean;
  canEdit: boolean;
}) {
  if (hasPreview) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- geprüftes PNG über eigene Route
      <img
        src={`/api/grafiken/${diagramId}/vorschau?v=${version}`}
        alt={`Vorschau: ${title}`}
        className="h-full w-full object-contain"
        loading="lazy"
        data-testid="diagram-thumb"
        data-source="server"
      />
    );
  }
  return <ClientThumb diagramId={diagramId} version={version} title={title} store={canEdit} />;
}

function ClientThumb({ diagramId, version, title, store }: { diagramId: string; version: number; title: string; store: boolean }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    // Kurz entprellen: eine Liste, die sich gerade live neu aufbaut, löst nichts doppelt aus.
    const t = setTimeout(() => {
      previewFor(diagramId, version, store)
        .then((png) => {
          if (cancelled) return;
          if (!png) return setState({ kind: "empty" });
          url = URL.createObjectURL(png);
          setState({ kind: "ready", url });
        })
        .catch(() => !cancelled && setState({ kind: "error" }));
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(t);
      if (url) URL.revokeObjectURL(url);
    };
  }, [diagramId, version, store]);

  if (state.kind === "ready") {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- im Browser gezeichnetes PNG (blob:)
      <img src={state.url} alt={`Vorschau: ${title}`} className="h-full w-full object-contain" data-testid="diagram-thumb" data-source="client" />
    );
  }
  return (
    <span className="flex h-full items-center justify-center text-xs text-muted" data-testid="diagram-thumb-placeholder" data-state={state.kind}>
      {state.kind === "loading" ? "Vorschau wird erstellt…" : state.kind === "empty" ? "Leere Zeichnung" : "Keine Vorschau"}
    </span>
  );
}
