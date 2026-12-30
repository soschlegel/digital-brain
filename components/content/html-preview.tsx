"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { FULLSCREEN_OVERLAY, FullscreenToggle, useFullscreen } from "@/components/fullscreen";

/**
 * Vorschau einer HTML-Datei (docs/komponenten/dateien.md#html-vorschau). `children`
 * ist die Quelltextansicht; der Rahmen entsteht erst nach dem Klick und
 * verschwindet mit „Quelltext“ wieder. `src` null = zu groß, nur Hinweis.
 *
 * Das HTML ist nicht vertrauenswürdig: nur `allow-scripts` (nie `allow-same-origin`,
 * -top-navigation, -popups, -forms), keine Browser-Funktionen (`allow=""`), kein
 * Referrer, keine postMessage-Schnittstelle. Die Kopfzeilen des Endpunkts
 * (lib/csp.ts) setzen dieselbe Sandbox noch einmal.
 */
export function HtmlPreview({ src, fileName, limit, children }: { src: string | null; fileName: string; limit: string; children: ReactNode }) {
  const [running, setRunning] = useState(false);
  const { fullscreen, setFullscreen } = useFullscreen();
  const box = useRef<HTMLDivElement>(null);

  // Hier zusätzlich das Vollbild des Browsers: Liegt der Fokus im Rahmen, erreicht
  // Esc die App nicht, der Browser beendet sein Vollbild aber immer. Wo es das
  // nicht gibt (iPhone), bleibt die Überlagerung mit dem Knopf.
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) setFullscreen(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [setFullscreen]);

  const leaveFullscreen = () => {
    setFullscreen(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  };
  const toggleFullscreen = () => {
    if (fullscreen) return leaveFullscreen();
    setFullscreen(true);
    void box.current?.requestFullscreen?.().catch(() => undefined);
  };

  if (src === null) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted" data-testid="html-preview-too-large">
          Zu groß für die Vorschau (höchstens {limit}). Hier steht nur der Quelltext.
        </p>
        {children}
      </div>
    );
  }
  return (
    <div ref={box} className={fullscreen ? `${FULLSCREEN_OVERLAY} gap-2` : "flex min-w-0 flex-col gap-2"} data-testid="html-preview" data-fullscreen={fullscreen ? "1" : "0"}>
      <div className="flex flex-wrap items-center gap-2">
        {running ? (
          <>
            <button
              type="button"
              className="btn"
              onClick={() => {
                leaveFullscreen();
                setRunning(false);
              }}
            >
              Quelltext
            </button>
            <FullscreenToggle fullscreen={fullscreen} onToggle={toggleFullscreen} />
            <span className="text-xs text-muted">Läuft abgeschottet, ohne Internet und ohne Zugriff auf Digital Brain.</span>
          </>
        ) : (
          <button type="button" className="btn" onClick={() => setRunning(true)}>
            Vorschau
          </button>
        )}
      </div>
      {running ? (
        <iframe
          src={src}
          title={`Vorschau: ${fileName}`}
          sandbox="allow-scripts"
          allow=""
          referrerPolicy="no-referrer"
          className={`w-full rounded-md border border-line bg-white ${fullscreen ? "min-h-0 flex-1" : "h-[75vh] min-h-[22rem]"}`}
          data-testid="html-preview-frame"
        />
      ) : (
        children
      )}
    </div>
  );
}
