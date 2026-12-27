"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { useFullscreen } from "@/components/fullscreen";
import { FitWidthIcon } from "@/components/shell/icons";
import { formatBytes } from "@/lib/format-bytes";

/**
 * PDF-Betrachter der App (docs/komponenten/dateien.md) — mit pdf.js statt
 * eingebettetem Browser-Betrachter: Android-Chrome (auch als installierte
 * PWA) hat für eingebettete PDFs keinen Betrachter und lädt die Datei nur
 * herunter.
 *
 * - pdf.js (`pdfjs-dist`) wird erst im Browser per dynamischem Import
 *   geladen (eigener Chunk); Worker, CMaps, Standardschriften und
 *   WebAssembly-Dekoder liefert die App selbst aus (/api/pdfjs/<version>/…),
 *   kein CDN. pdf.js 6 kennt kein `eval` mehr; PDF-eigenes JavaScript läuft
 *   nie (keine Scripting-Sandbox, kein XFA, keine Formular-Ebene).
 * - Daten kommen über die Inhaltsroute der Datei (Rechteprüfung dort),
 *   große Dateien in Stücken über Range-Anfragen.
 * - Seiten untereinander; gezeichnet werden nur Seiten in der Nähe des
 *   sichtbaren Bereichs, entfernte geben ihr Canvas wieder frei. Schärfe
 *   nach devicePixelRatio, begrenzt (höchstens 2 und eine Pixelobergrenze
 *   je Seite), damit der Speicher am Handy reicht.
 * - Textebene (auswählbar) und Links: nur http(s) als normale Links in
 *   neuem Tab (`noopener noreferrer`), Sprünge innerhalb des Dokuments als
 *   Knopf; alles andere (javascript:, Dateien, Aktionen) wird nicht angeboten.
 */

type PdfJs = typeof import("pdfjs-dist");
type PdfDocument = import("pdfjs-dist").PDFDocumentProxy;
type PdfPageProxy = import("pdfjs-dist").PDFPageProxy;

/** pdf.js-Maßstab 1 = 1 pt; 100 % Zoom = 96/72 CSS-Pixel je pt (wie Browser-Betrachter). */
const CSS_PER_PT = 96 / 72;
const ZOOM_STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
/**
 * „An Breite anpassen“ vergrößert höchstens bis hierhin. Die App nutzt die
 * volle Fensterbreite; ungedeckelt wäre eine A4-Seite auf einem 2560-px-Monitor
 * gut 2300 px breit und man sähe nur ein Drittel der Seite. 200 % lesen sich
 * noch bequem und lassen „Vergrößern“ immer Luft nach oben.
 */
const FIT_MAX_ZOOM = 2;
/**
 * Mindestabstand eines Zoomschritts zum aktuellen Wert (Faktor). Liegt die
 * eingepasste Breite knapp unter einer Stufe (z. B. 149,9 %), wäre der nächste
 * Schritt sonst praktisch unsichtbar — Anzeige und Seite blieben gleich.
 */
const MIN_STEP_FACTOR = 1.05;
const MAX_DPR = 2;
/** Obergrenze je Seiten-Canvas (Gerätepixel) — darüber wird unschärfer gezeichnet. */
const MAX_CANVAS_PIXELS = 8 * 1024 * 1024;
/** Seiten in diesem Abstand (Bildschirmhöhen) über/unter dem sichtbaren Bereich werden gezeichnet. */
const RENDER_MARGIN = "150% 0px";
const PAGE_GAP = 12;
/** Stückgröße beim Laden über Range-Anfragen. */
const RANGE_CHUNK = 256 * 1024;

let pdfjsPromise: Promise<PdfJs> | null = null;
function loadPdfJs(): Promise<PdfJs> {
  pdfjsPromise ??= import("pdfjs-dist").then((m) => {
    m.GlobalWorkerOptions.workerSrc = `/api/pdfjs/${m.version}/build/pdf.worker.min.mjs`;
    return m;
  });
  return pdfjsPromise;
}

type Dims = { w: number; h: number };
type LoadState =
  | { kind: "loading"; loaded: number; total: number }
  | { kind: "password"; wrong: boolean }
  | { kind: "error"; reason: "invalid" | "missing" | "other"; message: string }
  | { kind: "ready" };

export type PdfViewerProps = {
  /** Inhaltsroute der Datei bzw. Version (inline). */
  src: string;
  fileName: string;
  /** Größe in Bytes (Hinweis beim Laden). */
  size?: number;
  /** Download-Adresse (Content-Disposition: attachment). */
  downloadHref: string;
  /** „Im Browser öffnen“ — Rückfall auf den Betrachter des Browsers. */
  openHref?: string;
  /**
   * Die Quelle beantwortet `Range` mit 206 (Inhaltsroute der Dateien) und
   * `size` ist die genaue Größe: große PDFs werden dann stückweise geladen.
   */
  rangeRequests?: boolean;
  /** Höhe im normalen Modus (Tailwind-Klasse). */
  heightClass?: string;
  testId?: string;
};

function safeExternalUrl(url: unknown): string | null {
  if (typeof url !== "string") return null;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

/**
 * Range-Anbindung für pdf.js: holt angeforderte Bereiche per `Range`-Anfrage
 * (Antwort muss 206 mit genau diesem Bereich sein). Fehler melden sich über
 * `onError`; pdf.js bricht laufende Anfragen beim Schließen über `abort()` ab.
 */
function createRangeTransport(pdfjs: PdfJs, src: string, length: number, onError: (message: string) => void) {
  const ctrl = new AbortController();
  class RangeTransport extends pdfjs.PDFDataRangeTransport {
    override requestDataRange(begin: number, end: number) {
      fetch(src, { headers: { Range: `bytes=${begin}-${end - 1}` }, credentials: "same-origin", signal: ctrl.signal, cache: "no-store" })
        .then(async (res) => {
          if (res.status !== 206) throw new Error(`HTTP ${res.status}`);
          const chunk = new Uint8Array(await res.arrayBuffer());
          if (chunk.length !== end - begin) throw new Error("Bereich unvollständig");
          this.onDataRange(begin, chunk);
        })
        .catch(() => {
          if (!ctrl.signal.aborted) onError("Die Datei konnte nicht geladen werden (Verbindung unterbrochen, nicht gefunden oder keine Berechtigung).");
        });
    }
    override abort() {
      ctrl.abort();
    }
  }
  return new RangeTransport(length, null);
}

export function PdfViewer({
  src,
  fileName,
  size,
  downloadHref,
  openHref,
  rangeRequests = false,
  heightClass = "h-[75vh] min-h-[22rem]",
  testId = "pdf-viewer",
}: PdfViewerProps) {
  const [state, setState] = useState<LoadState>({ kind: "loading", loaded: 0, total: size ?? 0 });
  const [doc, setDoc] = useState<PdfDocument | null>(null);
  const [dims, setDims] = useState<Dims[]>([]);
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [width, setWidth] = useState(0);
  const [current, setCurrent] = useState(1);
  // Vollbild: Seite dahinter scrollt nicht; Esc beendet (components/fullscreen.tsx).
  const { fullscreen, toggle: toggleFullscreen } = useFullscreen();
  const [near, setNear] = useState<Set<number>>(() => new Set([0]));
  const scroller = useRef<HTMLDivElement>(null);
  const passwordCb = useRef<((pw: string) => void) | null>(null);
  const [password, setPassword] = useState("");

  // --- Laden -------------------------------------------------------------
  // Andere Datei → Anzeige schon beim Rendern zurücksetzen (nicht erst im
  // Effekt), damit kein Zwischenbild mit dem alten Dokument entsteht.
  const sourceKey = `${src}|${size ?? ""}|${rangeRequests}`;
  const [loadedFor, setLoadedFor] = useState(sourceKey);
  if (loadedFor !== sourceKey) {
    setLoadedFor(sourceKey);
    setState({ kind: "loading", loaded: 0, total: size ?? 0 });
    setDoc(null);
    setDims([]);
  }
  useEffect(() => {
    let cancelled = false;
    let task: import("pdfjs-dist").PDFDocumentLoadingTask | null = null;
    void (async () => {
      let pdfjs: PdfJs;
      try {
        pdfjs = await loadPdfJs();
      } catch {
        if (!cancelled) setState({ kind: "error", reason: "other", message: "Der PDF-Betrachter konnte nicht geladen werden." });
        return;
      }
      if (cancelled) return;
      const base = `/api/pdfjs/${pdfjs.version}/`;
      // Stückweise laden über eine eigene Range-Anbindung: Next.js 16 entfernt
      // Content-Length aus Antworten von Route-Handlern — pdf.js erkennt
      // Range-Unterstützung aber nur daran. Die Größe kennen wir aus der Datenbank.
      const ranged = rangeRequests && size !== undefined && size > 2 * RANGE_CHUNK;
      const transport = ranged
        ? createRangeTransport(pdfjs, src, size, (message) => {
            if (cancelled) return;
            setState({ kind: "error", reason: "missing", message });
            void task?.destroy();
          })
        : null;
      task = pdfjs.getDocument({
        ...(transport ? { range: transport } : { url: src }),
        cMapUrl: `${base}cmaps/`,
        cMapPacked: true,
        standardFontDataUrl: `${base}standard_fonts/`,
        wasmUrl: `${base}wasm/`,
        iccUrl: `${base}iccs/`,
        // Große Dateien in Stücken (Range) und nur, was gebraucht wird.
        rangeChunkSize: RANGE_CHUNK,
        disableStream: true,
        disableAutoFetch: true,
        enableXfa: false,
        // Keine Schriften vom System nachladen lassen, nur eingebettete/Standard.
        useSystemFonts: false,
        stopAtErrors: false,
      });
      task.onPassword = (update: (pw: string) => void, reason: number) => {
        if (cancelled) return;
        passwordCb.current = update;
        setState({ kind: "password", wrong: reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD });
      };
      task.onProgress = ({ loaded: l, total }: { loaded: number; total?: number }) => {
        if (!cancelled) setState((s) => (s.kind === "loading" ? { kind: "loading", loaded: l, total: total || s.total } : s));
      };
      try {
        const d = await task.promise;
        if (cancelled) return;
        const first = await d.getPage(1);
        const vp = first.getViewport({ scale: 1 });
        if (cancelled) return;
        setDims(Array.from({ length: d.numPages }, () => ({ w: vp.width, h: vp.height })));
        setDoc(d);
        setCurrent(1);
        setNear(new Set([0]));
        setState({ kind: "ready" });
      } catch (err) {
        if (cancelled) return;
        const name = (err as { name?: string })?.name;
        if (name === "InvalidPDFException") {
          setState({ kind: "error", reason: "invalid", message: "Die Datei ist kein gültiges PDF oder beschädigt." });
        } else if (name === "ResponseException" || name === "MissingPDFException") {
          setState({ kind: "error", reason: "missing", message: "Die Datei konnte nicht geladen werden (nicht gefunden oder keine Berechtigung)." });
        } else if (name === "PasswordException") {
          setState({ kind: "error", reason: "other", message: "Das PDF ist passwortgeschützt." });
        } else {
          setState({ kind: "error", reason: "other", message: "Das PDF konnte nicht angezeigt werden." });
        }
      }
    })();
    return () => {
      cancelled = true;
      passwordCb.current = null;
      // Zerstört auch das geladene Dokument (Worker-Speicher).
      void task?.destroy();
    };
  }, [src, size, rangeRequests]);

  // --- Breite des Anzeigebereichs ------------------------------------------
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, [state.kind, fullscreen]);

  const fitZoom = useMemo(() => {
    const first = dims[0];
    if (!first || width <= 0) return 1;
    return Math.min(FIT_MAX_ZOOM, Math.max(0.1, (width - 2 * PAGE_GAP) / (first.w * CSS_PER_PT)));
  }, [dims, width]);
  const effectiveZoom = zoom === "fit" ? fitZoom : zoom;
  const cssScale = effectiveZoom * CSS_PER_PT;

  // --- Sichtbare Seiten -----------------------------------------------------
  useEffect(() => {
    const root = scroller.current;
    if (!root || !doc) return;
    const io = new IntersectionObserver(
      (entries) => {
        setNear((prev) => {
          const next = new Set(prev);
          for (const e of entries) {
            const i = Number((e.target as HTMLElement).dataset.index);
            if (e.isIntersecting) next.add(i);
            else next.delete(i);
          }
          return next;
        });
      },
      { root, rootMargin: RENDER_MARGIN },
    );
    for (const el of root.querySelectorAll<HTMLElement>("[data-pdf-page]")) io.observe(el);
    return () => io.disconnect();
  }, [doc, dims.length]);

  // Aktuelle Seite: die, deren Fläche die Mitte des oberen Drittels kreuzt.
  const updateCurrent = useCallback(() => {
    const root = scroller.current;
    if (!root) return;
    const mark = root.getBoundingClientRect().top + root.clientHeight / 3;
    let page = 1;
    for (const el of root.querySelectorAll<HTMLElement>("[data-pdf-page]")) {
      if (el.getBoundingClientRect().top <= mark) page = Number(el.dataset.index) + 1;
      else break;
    }
    setCurrent(page);
  }, []);
  const rafId = useRef(0);
  const onScroll = () => {
    cancelAnimationFrame(rafId.current);
    rafId.current = requestAnimationFrame(updateCurrent);
  };

  // Beim Zoomen die aktuelle Stelle halten (relativ zur Seite).
  const anchor = useRef<{ page: number; frac: number } | null>(null);
  const setZoomKeepingPlace = (z: number | "fit") => {
    const root = scroller.current;
    const el = root?.querySelector<HTMLElement>(`[data-index="${current - 1}"]`);
    if (root && el) {
      // Bezugslinie wie bei der Seitenanzeige (oberes Drittel): dieselbe Stelle
      // der Seite bleibt dort, die angezeigte Seite also gleich.
      const mark = root.scrollTop + root.clientHeight / 3;
      anchor.current = { page: current - 1, frac: el.offsetHeight > 0 ? (mark - el.offsetTop) / el.offsetHeight : 0 };
    }
    setZoom(z);
  };
  useLayoutEffect(() => {
    const root = scroller.current;
    const a = anchor.current;
    if (!root || !a) return;
    anchor.current = null;
    const el = root.querySelector<HTMLElement>(`[data-index="${a.page}"]`);
    if (el) root.scrollTop = el.offsetTop + Math.min(1, Math.max(0, a.frac)) * el.offsetHeight - root.clientHeight / 3;
  }, [cssScale]);

  const goTo = useCallback((index: number) => {
    const root = scroller.current;
    const el = root?.querySelector<HTMLElement>(`[data-index="${index}"]`);
    if (root && el) root.scrollTo({ top: el.offsetTop - PAGE_GAP / 2 });
  }, []);

  const onDims = useCallback((index: number, d: Dims) => {
    setDims((prev) => (prev[index] && prev[index].w === d.w && prev[index].h === d.h ? prev : prev.map((x, i) => (i === index ? d : x))));
  }, []);

  const zoomOut = () => {
    const z = effectiveZoom;
    const next = [...ZOOM_STEPS].reverse().find((s) => s * MIN_STEP_FACTOR <= z) ?? ZOOM_STEPS[0];
    setZoomKeepingPlace(next);
  };
  const zoomIn = () => {
    const z = effectiveZoom;
    const next = ZOOM_STEPS.find((s) => s >= z * MIN_STEP_FACTOR) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
    setZoomKeepingPlace(next);
  };

  const pages = doc ? dims.length : 0;
  const ready = state.kind === "ready" && doc;
  const toolBtn = "inline-flex h-10 min-w-9 items-center justify-center rounded px-1.5 text-sm hover:bg-bg disabled:opacity-40 sm:h-8 sm:min-w-8 sm:px-2";

  return (
    <div
      className={
        fullscreen
          ? "fixed inset-0 z-50 flex flex-col bg-bg pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)]"
          : "flex min-w-0 flex-col overflow-hidden rounded-lg border border-line bg-surface"
      }
      data-testid={testId}
      data-state={state.kind}
      data-pages={pages || undefined}
      data-fullscreen={fullscreen ? "1" : "0"}
      role="region"
      aria-label={`PDF: ${fileName}`}
    >
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1 border-b border-line bg-surface px-1.5 py-1" role="toolbar" aria-label="PDF-Betrachter">
        <button type="button" className={toolBtn} aria-label="Vorherige Seite" disabled={!ready || current <= 1} onClick={() => goTo(current - 2)}>
          ‹
        </button>
        <span className="min-w-[3.5rem] text-center text-sm tabular-nums sm:min-w-[4.5rem]" data-testid="pdf-page-indicator" aria-live="polite">
          {ready ? `${current} / ${pages}` : "– / –"}
        </span>
        <button type="button" className={toolBtn} aria-label="Nächste Seite" disabled={!ready || current >= pages} onClick={() => goTo(current)}>
          ›
        </button>
        <span className="mx-1 hidden h-5 w-px bg-line sm:inline-block" aria-hidden />
        <button type="button" className={toolBtn} aria-label="Verkleinern" disabled={!ready || effectiveZoom <= ZOOM_STEPS[0] + 0.001} onClick={zoomOut}>
          −
        </button>
        <span className="w-11 text-center text-sm tabular-nums sm:w-12" data-testid="pdf-zoom">
          {Math.round(effectiveZoom * 100)} %
        </span>
        <button
          type="button"
          className={toolBtn}
          aria-label="Vergrößern"
          disabled={!ready || effectiveZoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1] - 0.001}
          onClick={zoomIn}
        >
          +
        </button>
        <button type="button" className={toolBtn} aria-pressed={zoom === "fit"} aria-label="An Breite anpassen" disabled={!ready} onClick={() => setZoomKeepingPlace("fit")} title="An Breite anpassen">
          <FitWidthIcon />
        </button>
        <div className="flex w-full items-center justify-between gap-1 sm:ml-auto sm:w-auto sm:justify-end">
          <button type="button" className={toolBtn} aria-pressed={fullscreen} onClick={toggleFullscreen}>
            {fullscreen ? "Vollbild beenden" : "Vollbild"}
          </button>
          <a href={downloadHref} download className={toolBtn} data-testid="pdf-download">
            Herunterladen
          </a>
          {openHref && (
            <a href={openHref} target="_blank" rel="noopener" data-new-tab="" className={toolBtn} data-testid="pdf-open-browser" title="Im Betrachter des Browsers öffnen (neuer Tab)">
              Im Browser öffnen
            </a>
          )}
        </div>
      </div>

      <div
        ref={scroller}
        onScroll={onScroll}
        className={`relative overflow-auto bg-bg ${fullscreen ? "min-h-0 flex-1" : heightClass}`}
        data-testid="pdf-scroller"
        tabIndex={0}
        aria-label="Seiten"
      >
        {state.kind === "loading" && (
          <p className="p-4 text-sm text-muted" role="status">
            Lädt PDF …{state.total > 0 ? ` ${state.loaded > 0 ? `${Math.min(100, Math.round((state.loaded / state.total) * 100))} % von ` : ""}${formatBytes(state.total)}` : ""}
          </p>
        )}
        {state.kind === "error" && (
          <div className="flex flex-col gap-2 p-4 text-sm" role="alert" data-testid="pdf-error" data-reason={state.reason}>
            <p className="text-danger">{state.message}</p>
            <p className="text-muted">
              Du kannst die Datei herunterladen{openHref ? " oder im Betrachter des Browsers öffnen" : ""}.
            </p>
          </div>
        )}
        {state.kind === "password" && (
          <form
            className="flex max-w-sm flex-col gap-2 p-4 text-sm"
            data-testid="pdf-password"
            onSubmit={(e) => {
              e.preventDefault();
              passwordCb.current?.(password);
              setState({ kind: "loading", loaded: 0, total: size ?? 0 });
            }}
          >
            <p>{state.wrong ? "Falsches Passwort — bitte erneut versuchen." : "Dieses PDF ist passwortgeschützt."}</p>
            <label className="label" htmlFor={`${testId}-pw`}>
              Passwort
            </label>
            <div className="flex gap-2">
              <input id={`${testId}-pw`} type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" />
              <button type="submit" className="btn">
                Öffnen
              </button>
            </div>
          </form>
        )}
        {ready && (
          <div className="flex flex-col items-center" style={{ gap: PAGE_GAP, padding: PAGE_GAP }}>
            {dims.map((d, i) => (
              <PdfPage key={i} doc={doc} index={i} dims={d} cssScale={cssScale} active={near.has(i)} onDims={onDims} onJump={goTo} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function deviceScale(cssW: number, cssH: number): number {
  const dpr = Math.min(typeof window === "undefined" ? 1 : window.devicePixelRatio || 1, MAX_DPR);
  const area = cssW * cssH;
  if (area * dpr * dpr <= MAX_CANVAS_PIXELS) return dpr;
  return Math.max(0.5, Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, area)));
}

type LinkBox = { key: string; left: number; top: number; width: number; height: number } & ({ kind: "url"; href: string } | { kind: "page"; index: number });

/** Eine Seite: Platzhalter in richtiger Größe; gezeichnet nur, solange `active`. */
function PdfPage({
  doc,
  index,
  dims,
  cssScale,
  active,
  onDims,
  onJump,
}: {
  doc: PdfDocument;
  index: number;
  dims: Dims;
  cssScale: number;
  active: boolean;
  onDims: (index: number, d: Dims) => void;
  onJump: (index: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [rendered, setRendered] = useState(false);
  const [links, setLinks] = useState<LinkBox[]>([]);
  const cssW = Math.floor(dims.w * cssScale);
  const cssH = Math.floor(dims.h * cssScale);

  useEffect(() => {
    const canvas = canvasRef.current;
    const textDiv = textRef.current;
    if (!active || !canvas || !textDiv) return;
    let cancelled = false;
    let renderTask: import("pdfjs-dist").RenderTask | null = null;
    let textLayer: import("pdfjs-dist").TextLayer | null = null;
    let page: PdfPageProxy | null = null;
    void (async () => {
      try {
        const pdfjs = await loadPdfJs();
        page = await doc.getPage(index + 1);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        onDims(index, { w: base.width, h: base.height });
        const viewport = page.getViewport({ scale: cssScale });
        const scale = deviceScale(viewport.width, viewport.height);
        // Erst zeichnen, dann tauschen wäre flackerfreier; so bleibt der Speicher klein.
        canvas.width = Math.max(1, Math.floor(viewport.width * scale));
        canvas.height = Math.max(1, Math.floor(viewport.height * scale));
        renderTask = page.render({
          canvas,
          viewport,
          transform: scale !== 1 ? [scale, 0, 0, scale, 0, 0] : undefined,
          annotationMode: pdfjs.AnnotationMode.ENABLE,
        });
        await renderTask.promise;
        if (cancelled) return;
        setRendered(true);

        textDiv.replaceChildren();
        textLayer = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: textDiv, viewport });
        await textLayer.render().catch(() => undefined);
        if (cancelled) return;

        const annots = await page.getAnnotations({ intent: "display" });
        if (cancelled) return;
        const boxes: LinkBox[] = [];
        for (const [n, a] of annots.entries()) {
          if (a.subtype !== "Link" || !Array.isArray(a.rect)) continue;
          const [x1, y1] = viewport.convertToViewportPoint(a.rect[0], a.rect[1]) as [number, number];
          const [x2, y2] = viewport.convertToViewportPoint(a.rect[2], a.rect[3]) as [number, number];
          const geo = { key: `${n}`, left: Math.min(x1, x2), top: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
          const href = safeExternalUrl(a.url);
          if (href) {
            boxes.push({ ...geo, kind: "url", href });
            continue;
          }
          const target = await resolveDest(doc, a.dest).catch(() => null);
          if (target !== null) boxes.push({ ...geo, kind: "page", index: target });
        }
        if (!cancelled) setLinks(boxes);
      } catch (err) {
        if ((err as { name?: string })?.name !== "RenderingCancelledException") console.warn("[pdf] Seite", index + 1, err);
      }
    })();
    return () => {
      cancelled = true;
      renderTask?.cancel();
      textLayer?.cancel();
      // Speicher freigeben: Canvas leeren, Seite aufräumen.
      canvas.width = 0;
      canvas.height = 0;
      textDiv.replaceChildren();
      setRendered(false);
      setLinks([]);
      page?.cleanup();
    };
  }, [active, doc, index, cssScale, onDims]);

  return (
    <div
      data-pdf-page
      data-index={index}
      data-testid={`pdf-page-${index + 1}`}
      data-rendered={rendered ? "1" : "0"}
      className="relative shrink-0 bg-white shadow-sm ring-1 ring-line"
      style={
        {
          width: cssW,
          height: cssH,
          "--scale-factor": cssScale,
          "--total-scale-factor": cssScale,
          "--scale-round-x": "1px",
          "--scale-round-y": "1px",
        } as React.CSSProperties
      }
      aria-label={`Seite ${index + 1}`}
    >
      <canvas ref={canvasRef} className="absolute left-0 top-0" style={{ width: cssW, height: cssH }} aria-hidden />
      <div ref={textRef} className="pdf-text-layer" />
      {links.map((l) =>
        l.kind === "url" ? (
          <a
            key={l.key}
            href={l.href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="absolute z-10 hover:bg-accent-500/15"
            style={{ left: l.left, top: l.top, width: l.width, height: l.height }}
            title={l.href}
            data-testid="pdf-link"
          >
            <span className="sr-only">{l.href}</span>
          </a>
        ) : (
          <button
            key={l.key}
            type="button"
            className="absolute z-10 hover:bg-accent-500/15"
            style={{ left: l.left, top: l.top, width: l.width, height: l.height }}
            onClick={() => onJump(l.index)}
            title={`Zu Seite ${l.index + 1}`}
          >
            <span className="sr-only">Zu Seite {l.index + 1}</span>
          </button>
        ),
      )}
    </div>
  );
}

/** Ziel eines internen Sprungs → Seitenindex (oder null). */
async function resolveDest(doc: PdfDocument, dest: unknown): Promise<number | null> {
  let explicit: unknown = dest;
  if (typeof dest === "string") explicit = await doc.getDestination(dest);
  if (!Array.isArray(explicit) || explicit.length === 0) return null;
  const ref = explicit[0] as unknown;
  if (typeof ref === "number") return ref >= 0 && ref < doc.numPages ? ref : null;
  if (ref && typeof ref === "object" && "num" in ref) return doc.getPageIndex(ref as { num: number; gen: number });
  return null;
}
