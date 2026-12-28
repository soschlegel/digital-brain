"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { FULLSCREEN_OVERLAY, FullscreenToggle, useFullscreen } from "@/components/fullscreen";
import { MERMAID_TEMPLATES } from "@/lib/diagrams/templates";

import { DiagramRemoteNotice, useDiagramRemoteChange } from "./remote-change";
import { downloadBlob, fileBaseName, renderMermaid, svgDataUrl, svgToPng, useColorScheme } from "./mermaid-client";
import { saveDiagram, saveStatusText, type SaveStatus } from "./save-client";

/**
 * Mermaid-Editor: Quelltext links, Live-Vorschau rechts (mobil
 * untereinander). Bei Syntaxfehlern bleibt die letzte gültige Vorschau
 * stehen, darüber die Fehlermeldung. Speichern explizit (Knopf, Strg+S).
 * Vollbild als Überlagerung (components/fullscreen.tsx); Esc beendet es.
 */
type MermaidView = "source" | "split" | "preview";
const MERMAID_VIEWS: readonly MermaidView[] = ["source", "split", "preview"];
const MERMAID_VIEW_LABEL: Record<MermaidView, string> = { source: "Quelltext", split: "Geteilt", preview: "Vorschau" };

export function MermaidEditor({
  diagramId,
  title,
  initialContent,
  version,
  readOnly,
  onSaved,
  notice,
}: {
  diagramId: string;
  title: string;
  initialContent: string;
  version: number;
  readOnly: boolean;
  onSaved?: (version: number) => void;
  /** Hinweis über den Knöpfen, auch im Vollbild (öffentlich geteiltes Topic). */
  notice?: ReactNode;
}) {
  const [source, setSource] = useState(initialContent);
  const [saved, setSaved] = useState({ content: initialContent, version });
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Für welchen Quelltext/welches Farbschema die Vorschau zuletzt fertig wurde;
  // weicht das ab, läuft gerade eine neue Darstellung.
  const [renderedFor, setRenderedFor] = useState<{ source: string; theme: string } | null>(null);
  const [status, setStatus] = useState<SaveStatus>(readOnly ? { state: "readonly" } : { state: "saved", version });
  const [exportError, setExportError] = useState<string | null>(null);
  const dirty = !readOnly && source !== saved.content;
  const theme = useColorScheme();
  const { fullscreen, toggle } = useFullscreen();
  // Ansicht: nur Quelltext, beides oder nur das Ergebnis (wie im Notiz-Editor).
  const [view, setView] = useState<MermaidView>("split");

  const rendering = renderedFor?.source !== source || renderedFor.theme !== theme;

  // Vorschau entprellt neu rendern; die letzte gültige bleibt bei Fehlern stehen.
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => {
      void renderMermaid(source).then((r) => {
        if (cancelled) return;
        setRenderedFor({ source, theme });
        if (r.ok) {
          setSvg(r.svg);
          setError(null);
        } else {
          setError(r.error);
        }
      });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [source, theme]);

  // Status beim Rendern nachführen, sobald sich „ungespeichert“ oder der
  // gespeicherte Stand ändert (statt eines zweiten Renderdurchgangs per Effekt).
  const statusKey = `${dirty}|${readOnly}|${saved.version}`;
  const [statusFor, setStatusFor] = useState<string | null>(null);
  if (statusFor !== statusKey) {
    setStatusFor(statusKey);
    if (!readOnly) {
      setStatus((s) => (s.state === "saving" ? s : dirty ? { state: "dirty" } : s.state === "error" ? s : { state: "saved", version: saved.version }));
    }
  }

  const savingRef = useRef(false);
  const savedVersionRef = useRef(saved.version);
  const remote = useDiagramRemoteChange(diagramId, !readOnly, () => savedVersionRef.current, () => savingRef.current);
  const save = useCallback(async () => {
    if (readOnly || savingRef.current) return;
    savingRef.current = true;
    const content = source;
    setStatus({ state: "saving" });
    const res = await saveDiagram(diagramId, { content, baseVersion: saved.version });
    // Vor dem Freigeben setzen: Das eigene Ereignis darf keinen Hinweis auslösen.
    if (res.ok) savedVersionRef.current = res.version;
    savingRef.current = false;
    if (res.ok) {
      setSaved({ content, version: res.version });
      setStatus({ state: "saved", version: res.version });
      if (res.changed) onSaved?.(res.version);
    } else {
      setStatus({ state: "error", message: res.error });
    }
  }, [diagramId, onSaved, readOnly, saved.version, source]);

  // Strg+S / Cmd+S
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save]);

  // Warnung beim Verlassen mit ungespeicherten Änderungen
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [dirty]);

  const exportSvg = () => {
    if (!svg) return;
    downloadBlob(new Blob([svg], { type: "image/svg+xml" }), `${fileBaseName(title)}.svg`);
  };
  const exportPng = async () => {
    if (!svg) return;
    setExportError(null);
    try {
      downloadBlob(await svgToPng(svg), `${fileBaseName(title)}.png`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "PNG-Export fehlgeschlagen.");
    }
  };

  return (
    <div
      className={fullscreen ? `${FULLSCREEN_OVERLAY} gap-2` : "flex flex-col gap-3"}
      data-testid="mermaid-editor"
      data-fullscreen={fullscreen ? "1" : "0"}
    >
      {notice}
      <DiagramRemoteNotice remote={remote} onReload={() => window.location.reload()} />
      <div className="flex flex-wrap items-center gap-2">
        <FullscreenToggle fullscreen={fullscreen} onToggle={toggle} />
        <div role="group" aria-label="Ansicht" className="inline-flex rounded-md border border-line bg-surface p-0.5" data-testid="mermaid-view">
          {MERMAID_VIEWS.map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              className={`min-h-10 rounded px-2.5 py-1 text-sm sm:min-h-0 ${view === v ? "bg-accent-600 text-white" : "hover:bg-bg"}`}
              onClick={() => setView(v)}
            >
              {MERMAID_VIEW_LABEL[v]}
            </button>
          ))}
        </div>
        {!readOnly && (
          <>
            <button type="button" className="btn-primary" onClick={() => void save()} disabled={!dirty || status.state === "saving"}>
              Speichern
            </button>
            <label htmlFor="mermaid-template" className="sr-only">
              Vorlage einfügen
            </label>
            <select
              id="mermaid-template"
              className="input w-auto"
              value=""
              onChange={(e) => {
                const tpl = MERMAID_TEMPLATES.find((t) => t.id === e.target.value);
                if (!tpl) return;
                if (source.trim() && source !== tpl.source && !window.confirm(`Quelltext durch die Vorlage „${tpl.label}“ ersetzen?`)) return;
                setSource(tpl.source);
              }}
            >
              <option value="">Vorlage einfügen…</option>
              {MERMAID_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </>
        )}
        <button type="button" className="btn" onClick={exportSvg} disabled={!svg}>
          Export SVG
        </button>
        <button type="button" className="btn" onClick={() => void exportPng()} disabled={!svg}>
          Export PNG
        </button>
        <span role="status" className={`text-sm ${status.state === "error" ? "text-danger" : "text-muted"}`} data-testid="save-status">
          {saveStatusText(status)}
        </span>
        {exportError && <span className="text-sm text-danger">{exportError}</span>}
      </div>

      {/* Im Vollbild teilen sich Quelltext und Vorschau die Höhe: schmal
          untereinander je zur Hälfte, breit nebeneinander in voller Höhe. */}
      <div className={`grid gap-4 ${view === "split" ? "lg:grid-cols-2" : ""} ${fullscreen ? `min-h-0 flex-1 ${view === "split" ? "grid-rows-2 lg:grid-rows-1" : ""}` : ""}`}>
        <div className={`min-h-0 flex-col ${view === "preview" ? "hidden" : "flex"}`}>
          <label htmlFor="mermaid-source" className="label">
            Quelltext
          </label>
          <textarea
            id="mermaid-source"
            className={`input flex-1 font-mono text-sm ${fullscreen ? "min-h-0 resize-none" : "min-h-[16rem] sm:min-h-[24rem] lg:min-h-[60vh]"}`}
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
            value={source}
            readOnly={readOnly}
            onChange={(e) => setSource(e.target.value)}
            data-testid="mermaid-source"
          />
        </div>
        <div className={`min-h-0 flex-col ${view === "source" ? "hidden" : "flex"}`}>
          <span className="label">Vorschau</span>
          <div
            className={`flex flex-1 flex-col gap-2 rounded-md border border-line bg-surface p-3 ${fullscreen ? "min-h-0" : "min-h-[24rem] lg:min-h-[60vh]"}`}
            data-testid="mermaid-preview-pane"
          >
            {error && (
              <div role="alert" className="rounded-md border border-danger/40 bg-danger/10 p-2 text-sm text-danger" data-testid="mermaid-error">
                <p className="font-medium">Syntaxfehler{svg ? " — gezeigt wird die letzte gültige Vorschau" : ""}:</p>
                <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-xs">{error}</pre>
              </div>
            )}
            <div className={`flex min-h-0 flex-1 justify-center overflow-auto ${view === "preview" ? "items-center" : "items-start"}`}>
              {svg ? (
                // eslint-disable-next-line @next/next/no-img-element -- SVG als Data-URL im <img>: keine Skripte, kein Inline-SVG
                <img
                  src={svgDataUrl(svg)}
                  alt={`Vorschau: ${title}`}
                  // Nur Vorschau: das Diagramm füllt die Fläche (im Vollbild das ganze Fenster).
                  className={view === "preview" ? (fullscreen ? "h-full w-full object-contain" : "w-full") : "max-w-full"}
                  data-testid="mermaid-preview"
                />
              ) : (
                !error && <span className="muted">{rendering ? "Vorschau wird erstellt…" : ""}</span>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
