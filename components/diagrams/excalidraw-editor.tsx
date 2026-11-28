"use client";

import "@excalidraw/excalidraw/index.css";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { PREVIEW_MAX_BYTES } from "@/lib/diagrams/content";

import { downloadBlob, fileBaseName, useColorScheme } from "./mermaid-client";
import { saveDiagram, saveStatusText, type SaveStatus } from "./save-client";

// Schriften aus der eigenen App statt vom CDN (offline auf der NAS), siehe
// app/api/excalidraw-assets/fonts. Muss gesetzt sein, bevor Excalidraw lädt.
if (typeof window !== "undefined") {
  (window as unknown as { EXCALIDRAW_ASSET_PATH?: string }).EXCALIDRAW_ASSET_PATH = "/api/excalidraw-assets/";
}

/** Excalidraw nur im Browser laden (greift beim Import auf window zu). */
const Excalidraw = dynamic(async () => (await import("@excalidraw/excalidraw")).Excalidraw, {
  ssr: false,
  loading: () => <p className="muted p-4">Editor wird geladen…</p>,
});

const AUTOSAVE_MS = 2000;
const UI_OPTIONS = { canvasActions: { loadScene: false, saveToActiveFile: false, toggleTheme: false } } as const;
const PREVIEW_EDGE = 480;

type SceneElement = { id: string; version: number; isDeleted?: boolean; type: string; fileId?: string | null };
type Files = Record<string, unknown>;

/** Billiger Fingerabdruck des Inhalts — onChange feuert auch bei Auswahl/Zoom. */
function signature(elements: readonly SceneElement[], bg: string, files: Files): string {
  let sum = 0;
  for (const e of elements) sum += e.version;
  return `${elements.length}:${sum}:${bg}:${Object.keys(files).length}`;
}

function parseScene(content: string): { elements: unknown[]; appState: Record<string, unknown>; files: Files } {
  try {
    const data = JSON.parse(content) as { elements?: unknown[]; appState?: Record<string, unknown>; files?: Files };
    return { elements: data.elements ?? [], appState: data.appState ?? {}, files: data.files ?? {} };
  } catch {
    return { elements: [], appState: {}, files: {} };
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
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
  onSaved,
}: {
  diagramId: string;
  title: string;
  initialContent: string;
  version: number;
  readOnly: boolean;
  onSaved?: (version: number) => void;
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
  // Vollbild (vor allem fürs Handy): Zeichenfläche über die ganze Seite.
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    if (!fullscreen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [fullscreen]);

  const setApi = useCallback((api: ExcalidrawImperativeAPI) => {
    apiRef.current = api;
  }, []);

  const currentSig = useCallback(() => {
    const api = apiRef.current;
    if (!api) return null;
    return signature(api.getSceneElementsIncludingDeleted() as readonly SceneElement[], api.getAppState().viewBackgroundColor, api.getFiles());
  }, []);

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
  const saveRef = useRef(save);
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
        fullscreen
          ? "fixed inset-0 z-50 flex flex-col gap-2 bg-bg p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pt-[max(0.5rem,env(safe-area-inset-top))]"
          : "flex flex-col gap-3"
      }
      data-testid="excalidraw-editor"
      data-fullscreen={fullscreen ? "1" : "0"}
    >
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn" aria-pressed={fullscreen} onClick={() => setFullscreen((f) => !f)}>
          {fullscreen ? "Vollbild beenden" : "Vollbild"}
        </button>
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
