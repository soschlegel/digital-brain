"use client";

import "@excalidraw/excalidraw/index.css";

import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { FULLSCREEN_OVERLAY, FullscreenToggle, useFullscreen } from "@/components/fullscreen";
import { PREVIEW_MAX_BYTES } from "@/lib/diagrams/limits";

import { PREVIEW_EDGE, blobToDataUrl, parseScene, renderScenePng, storeMissingPreview } from "./excalidraw-preview";
import { downloadBlob, fileBaseName, useColorScheme } from "./mermaid-client";
import { DiagramRemoteNotice, useDiagramRemoteChange } from "./remote-change";
import { saveDiagram, saveStatusText, type SaveStatus } from "./save-client";

// Schriften aus der eigenen App statt vom CDN (offline auf der NAS), siehe
// app/api/excalidraw-assets/fonts — setzt excalidraw-preview.ts beim Import,
// also bevor Excalidraw lädt.

/** Excalidraw nur im Browser laden (greift beim Import auf window zu). */
const Excalidraw = dynamic(async () => (await import("@excalidraw/excalidraw")).Excalidraw, {
  ssr: false,
  loading: () => <p className="muted p-4">Editor wird geladen…</p>,
});

const AUTOSAVE_MS = 2000;
const UI_OPTIONS = { canvasActions: { loadScene: false, saveToActiveFile: false, toggleTheme: false } } as const;

type SceneElement = { id: string; version: number; isDeleted?: boolean; type: string; fileId?: string | null };
type Files = Record<string, unknown>;

/** Billiger Fingerabdruck des Inhalts — onChange feuert auch bei Auswahl/Zoom. */
function signature(elements: readonly SceneElement[], bg: string, files: Files): string {
  let sum = 0;
  for (const e of elements) sum += e.version;
  return `${elements.length}:${sum}:${bg}:${Object.keys(files).length}`;
}

/**
 * Hat Excalidraw für Esc gerade etwas zu tun (laufende Eingabe, offenes
 * Menü/Dialog, anderes Werkzeug als „Auswahl“)? Eine bloße Auswahl zählt
 * nicht — die hebt Esc in Excalidraw ohnehin nicht auf.
 */
function excalidrawHandlesEscape(s: AppState): boolean {
  return Boolean(
    s.editingTextElement ||
      s.newElement ||
      s.multiElement ||
      s.editingLinearElement ||
      s.croppingElementId ||
      s.openMenu ||
      s.openPopup ||
      s.openDialog ||
      s.contextMenu ||
      s.activeTool.type !== "selection",
  );
}

/**
 * Excalidraw-Editor: speichert explizit (Knopf, Strg+S) und automatisch
 * (entprellt) über PUT /api/grafiken/<id>; beim Speichern entsteht im
 * Browser ein kleines PNG-Vorschaubild für die Übersicht.
 */
export function ExcalidrawEditor({
  diagramId,
  title,
  initialContent,
  version,
  readOnly,
  hasPreview = true,
  onSaved,
  notice,
}: {
  diagramId: string;
  title: string;
  initialContent: string;
  version: number;
  readOnly: boolean;
  /** Der aktuelle Stand hat ein gespeichertes Vorschaubild (sonst wird es beim Öffnen nachgeholt). */
  hasPreview?: boolean;
  onSaved?: (version: number) => void;
  /** Hinweis über den Knöpfen, auch im Vollbild (öffentlich geteiltes Topic). */
  notice?: ReactNode;
}) {
  const theme = useColorScheme();
  const initialData = useMemo(() => {
    const scene = parseScene(initialContent);
    // Typen von Excalidraw sind hier zu eng (eigene Element-Typen); Inhalt ist serverseitig geprüft.
    return { ...scene, scrollToContent: true } as never;
  }, [initialContent]);

  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const savedSig = useRef<string | null>(null);
  const savedVersion = useRef(version);
  const saving = useRef(false);
  // Letzter erfolgreicher Stand kam vom automatischen Speichern: Ein explizites
  // Speichern ohne Änderung macht ihn dann zur festen Version.
  const lastAuto = useRef(false);
  const interacted = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [status, setStatus] = useState<SaveStatus>(readOnly ? { state: "readonly" } : { state: "saved", version });
  const [elementCount, setElementCount] = useState<number | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const remote = useDiagramRemoteChange(diagramId, !readOnly, () => savedVersion.current, () => saving.current);

  // Fehlende Vorschau (Änderung über MCP, Wiederherstellen) einmal nachholen —
  // aus dem geladenen Stand, nicht aus späteren Eingaben. Der Server nimmt sie
  // nur für genau diese Version und nur, solange keine da ist.
  const backfilled = useRef(false);
  useEffect(() => {
    if (readOnly || hasPreview || backfilled.current) return;
    const t = setTimeout(() => {
      backfilled.current = true;
      void renderScenePng(parseScene(initialContent))
        .then((png) => (png ? storeMissingPreview(diagramId, version, png) : false))
        .catch(() => false);
    }, 1000);
    return () => clearTimeout(t);
  }, [diagramId, hasPreview, initialContent, readOnly, version]);

  // Vollbild: Zeichenfläche über das ganze Fenster. Excalidraw behandelt Esc
  // selbst (Text fertig, Linie abschließen, Werkzeug zurück, Menü zu) und
  // hält die Taste dabei immer an — deshalb entscheidet hier der Zustand vor
  // der Taste: Gibt es etwas abzubrechen, gehört Esc der Zeichnung, sonst
  // beendet es das Vollbild.
  const { fullscreen, toggle } = useFullscreen({
    onEscape: (e) => {
      const api = apiRef.current;
      const target = e.target instanceof Element ? e.target : null;
      if (!api || !target?.closest("[data-testid=excalidraw-container]")) return "exit";
      // Texteingaben (Beschriftung, Farbwert, Suche) schließt Excalidraw selbst.
      if (target.matches("textarea, select, [contenteditable=true], input:not([type=radio]):not([type=checkbox]):not([type=button])")) return "keep";
      return excalidrawHandlesEscape(api.getAppState()) ? "keep" : "exit";
    },
  });

  const setApi = useCallback((api: ExcalidrawImperativeAPI) => {
    apiRef.current = api;
  }, []);

  const currentSig = useCallback(() => {
    const api = apiRef.current;
    if (!api) return null;
    return signature(api.getSceneElementsIncludingDeleted() as readonly SceneElement[], api.getAppState().viewBackgroundColor, api.getFiles());
  }, []);

  // Immer die neueste save-Funktion (Timer, Tastenkürzel); vor save deklariert,
  // weil save sich selbst über sie neu einplant.
  const saveRef = useRef<(auto?: boolean) => Promise<void>>(async () => {});

  /** `auto`: aus der Zeichenpause (darf die letzte automatische Version ersetzen). */
  const save = useCallback(async (auto = false) => {
    const api = apiRef.current;
    if (readOnly || !api || saving.current) return;
    if (timer.current) clearTimeout(timer.current);
    const sig = currentSig();
    if (sig === savedSig.current && (auto || !lastAuto.current)) return;
    saving.current = true;
    setStatus({ state: "saving" });
    try {
      const mod = await import("@excalidraw/excalidraw");
      const appState = api.getAppState();
      const allFiles = api.getFiles();
      const live = api.getSceneElements();
      const used = new Set((live as readonly SceneElement[]).flatMap((e) => (e.type === "image" && e.fileId ? [e.fileId] : [])));
      const files = Object.fromEntries(Object.entries(allFiles).filter(([id]) => used.has(id)));
      const content = mod.serializeAsJSON(live, appState, files, "local");
      let preview: string | null = null;
      if (live.length > 0) {
        try {
          const blob = await mod.exportToBlob({
            elements: live,
            appState: { ...appState, exportBackground: true, exportWithDarkMode: false },
            files,
            mimeType: "image/png",
            maxWidthOrHeight: PREVIEW_EDGE,
          });
          if (blob.size <= PREVIEW_MAX_BYTES) preview = await blobToDataUrl(blob);
        } catch {
          preview = null; // Vorschau ist nur Beiwerk
        }
      }
      const res = await saveDiagram(diagramId, { content, baseVersion: savedVersion.current, preview, autosave: auto });
      if (res.ok) {
        savedSig.current = sig;
        savedVersion.current = res.version;
        lastAuto.current = auto;
        if (res.changed) onSaved?.(res.version);
        if (currentSig() !== sig) {
          setStatus({ state: "dirty" });
          timer.current = setTimeout(() => void saveRef.current(true), AUTOSAVE_MS);
        } else {
          setStatus({ state: "saved", version: res.version });
        }
      } else {
        setStatus({ state: "error", message: res.error });
      }
    } catch (err) {
      setStatus({ state: "error", message: err instanceof Error ? err.message : "Speichern fehlgeschlagen." });
    } finally {
      saving.current = false;
    }
  }, [currentSig, diagramId, onSaved, readOnly]);
  useEffect(() => {
    saveRef.current = save;
  }, [save]);

  const onChange = useCallback(
    (elements: readonly unknown[], appState: { viewBackgroundColor: string }, files: Files) => {
      const els = elements as readonly SceneElement[];
      setElementCount(els.filter((e) => !e.isDeleted).length);
      const sig = signature(els, appState.viewBackgroundColor, files);
      // Bis zur ersten Eingabe gilt jeder Stand als gespeichert: Excalidraw
      // meldet beim Laden selbst Änderungen (Szene wird aufbereitet), das
      // soll keine neue Version erzeugen.
      if (savedSig.current === null || !interacted.current) {
        savedSig.current = sig;
        return;
      }
      if (readOnly || sig === savedSig.current) return;
      // Gleichen Zustand zurückgeben: ein neues Objekt löste ein Re-Render aus,
      // auf das Excalidraw wieder mit onChange antwortet (Endlosschleife).
      setStatus((s) => (s.state === "saving" || s.state === "dirty" ? s : { state: "dirty" }));
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void saveRef.current(true), AUTOSAVE_MS);
    },
    [readOnly],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!readOnly && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveRef.current();
      }
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      if (!readOnly && (saving.current || (savedSig.current !== null && currentSig() !== savedSig.current))) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", onUnload);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [currentSig, readOnly]);

  const exportImage = async (kind: "png" | "svg") => {
    const api = apiRef.current;
    if (!api) return;
    setExportError(null);
    try {
      const mod = await import("@excalidraw/excalidraw");
      const elements = api.getSceneElements();
      if (elements.length === 0) throw new Error("Die Zeichnung ist leer.");
      const appState = { ...api.getAppState(), exportBackground: true, exportWithDarkMode: false };
      if (kind === "png") {
        const blob = await mod.exportToBlob({ elements, appState, files: api.getFiles(), mimeType: "image/png", exportPadding: 16 });
        downloadBlob(blob, `${fileBaseName(title)}.png`);
      } else {
        const svg = await mod.exportToSvg({ elements, appState, files: api.getFiles(), exportPadding: 16 });
        downloadBlob(new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" }), `${fileBaseName(title)}.svg`);
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "Export fehlgeschlagen.");
    }
  };

  return (
    <div
      className={
        fullscreen ? `${FULLSCREEN_OVERLAY} gap-2` : "flex flex-col gap-3"
      }
      data-testid="excalidraw-editor"
      data-fullscreen={fullscreen ? "1" : "0"}
    >
      {notice}
      <DiagramRemoteNotice remote={remote} onReload={() => window.location.reload()} />
      <div className="flex flex-wrap items-center gap-2">
        <FullscreenToggle fullscreen={fullscreen} onToggle={toggle} />
        {!readOnly && (
          <button type="button" className="btn-primary" onClick={() => void save()} disabled={status.state === "saving"}>
            Speichern
          </button>
        )}
        <button type="button" className="btn" onClick={() => void exportImage("svg")}>
          Export SVG
        </button>
        <button type="button" className="btn" onClick={() => void exportImage("png")}>
          Export PNG
        </button>
        <span role="status" className={`text-sm ${status.state === "error" ? "text-danger" : "text-muted"}`} data-testid="save-status">
          {saveStatusText(status)}
          {!readOnly && status.state !== "error" ? " · speichert automatisch" : ""}
        </span>
        {exportError && <span className="text-sm text-danger">{exportError}</span>}
      </div>
      <div
        className={`w-full overflow-hidden rounded-md border border-line ${fullscreen ? "min-h-0 flex-1" : "h-[70vh] min-h-[420px]"}`}
        data-testid="excalidraw-container"
        data-element-count={elementCount ?? ""}
        onPointerDownCapture={() => (interacted.current = true)}
        onKeyDownCapture={() => (interacted.current = true)}
        onDropCapture={() => (interacted.current = true)}
        onPasteCapture={() => (interacted.current = true)}
      >
        <Excalidraw
          excalidrawAPI={setApi}
          initialData={initialData}
          onChange={onChange as never}
          viewModeEnabled={readOnly}
          theme={theme}
          langCode="de-DE"
          name={title}
          UIOptions={UI_OPTIONS}
        />
      </div>
    </div>
  );
}
