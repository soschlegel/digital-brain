"use client";

import { useEffect, useState } from "react";

import type { PublicScene } from "@/lib/shares/render";

import { renderScenePng } from "./excalidraw-preview";

/** Längste Kante des Bilds — genug zum Hineinzoomen, klein genug fürs Handy. */
const EDGE = 4000;

/**
 * Excalidraw-Zeichnung für Besucher eines öffentlichen Links: im Browser zu
 * einem Bild gezeichnet (kein Editor, nichts änderbar). Bekommt die schon
 * bereinigte Szene (`publicScene`) — das gespeicherte Vorschaubild wäre zu
 * klein und fehlt manchmal.
 */
export function PublicExcalidraw({ scene, title }: { scene: PublicScene; title: string }) {
  const [state, setState] = useState<{ kind: "loading" | "empty" | "error" } | { kind: "ready"; url: string }>({ kind: "loading" });
  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    renderScenePng(scene, { edge: EDGE, scale: 2 })
      .then((png) => {
        if (cancelled) return;
        if (!png) return setState({ kind: "empty" });
        url = URL.createObjectURL(png);
        setState({ kind: "ready", url });
      })
      .catch(() => !cancelled && setState({ kind: "error" }));
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [scene]);

  if (state.kind === "ready") {
    // eslint-disable-next-line @next/next/no-img-element -- im Browser gezeichnetes PNG (blob:)
    return <img src={state.url} alt={title} className="mx-auto h-auto max-h-[80vh] w-auto max-w-full" data-testid="public-share-drawing" />;
  }
  return (
    <p className="muted" data-testid="public-share-drawing-placeholder" data-state={state.kind}>
      {state.kind === "loading" ? "Zeichnung wird geladen …" : state.kind === "empty" ? "Leere Zeichnung." : "Die Zeichnung lässt sich in diesem Browser nicht anzeigen."}
    </p>
  );
}
