/**
 * Mermaid im Browser: wird erst bei Bedarf geladen (dynamischer Import, nie
 * auf dem Server), mit `securityLevel: "strict"` und ohne HTML-Beschriftungen
 * (reines SVG — so lässt es sich gefahrlos als <img> zeigen und als PNG
 * exportieren). Das Ergebnis wird NIE als HTML eingesetzt, sondern als
 * Data-URL in ein <img> (dort laufen keine Skripte).
 */
import { useSyncExternalStore } from "react";

type MermaidApi = typeof import("mermaid").default;

let loaded: Promise<MermaidApi> | null = null;
let initializedTheme: "dark" | "default" | null = null;
let queue: Promise<unknown> = Promise.resolve();
let counter = 0;

/**
 * Dunkles Design aktiv? Feste Wahl der Person (data-theme an <html>,
 * lib/preferences/theme.ts) vor der Einstellung des Systems.
 */
export function prefersDark(): boolean {
  if (typeof window === "undefined") return false;
  const chosen = document.documentElement.dataset.theme;
  if (chosen === "dunkel") return true;
  if (chosen === "hell") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

async function getMermaid(): Promise<MermaidApi> {
  loaded ??= import("mermaid").then((m) => m.default);
  const mermaid = await loaded;
  const theme = prefersDark() ? "dark" : "default";
  if (initializedTheme !== theme) {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme,
      htmlLabels: false,
      flowchart: { htmlLabels: false },
      fontFamily: "ui-sans-serif, system-ui, sans-serif",
    });
    initializedTheme = theme;
  }
  return mermaid;
}

const DARK_QUERY = "(prefers-color-scheme: dark)";

/** Aktuelles Farbschema (feste Wahl bzw. System), reagiert auf Wechsel beider. */
export function useColorScheme(): "light" | "dark" {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(DARK_QUERY);
      mq.addEventListener("change", cb);
      const obs = new MutationObserver(cb);
      obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
      return () => {
        mq.removeEventListener("change", cb);
        obs.disconnect();
      };
    },
    () => (prefersDark() ? "dark" : "light"),
    () => "light",
  );
}

export type MermaidResult = { ok: true; svg: string } | { ok: false; error: string };

/** Kurze, verständliche Fehlermeldung aus einem Mermaid-Fehler. */
function describeError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const lines = raw.split("\n").map((l) => l.trimEnd()).filter(Boolean);
  const text = lines.slice(0, 6).join("\n");
  if (/No diagram type detected/i.test(raw)) return "Unbekannte Diagrammart. Die erste Zeile muss die Art nennen, z. B. „flowchart TD“ oder „sequenceDiagram“.";
  return text.length > 600 ? `${text.slice(0, 600)}…` : text || "Unbekannter Fehler.";
}

/**
 * Rendert Quelltext zu SVG (Text). Aufrufe laufen nacheinander, weil Mermaid
 * global konfiguriert ist und beim Rendern Hilfselemente ins DOM hängt.
 */
export function renderMermaid(source: string): Promise<MermaidResult> {
  const run = async (): Promise<MermaidResult> => {
    const id = `mmd-${Date.now().toString(36)}-${counter++}`;
    try {
      const mermaid = await getMermaid();
      if (!source.trim()) return { ok: false, error: "Kein Quelltext." };
      await mermaid.parse(source);
      const { svg } = await mermaid.render(id, source);
      return { ok: true, svg };
    } catch (err) {
      return { ok: false, error: describeError(err) };
    } finally {
      // Bei Fehlern lässt Mermaid gelegentlich Hilfselemente zurück.
      document.getElementById(id)?.remove();
      document.getElementById(`d${id}`)?.remove();
    }
  };
  const p = queue.then(run, run);
  queue = p;
  return p;
}

export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Größe eines Mermaid-SVG aus viewBox bzw. width/height. */
function svgSize(svg: string): { width: number; height: number } {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  const el = doc.documentElement;
  const vb = el.getAttribute("viewBox")?.split(/[\s,]+/).map(Number);
  if (vb && vb.length === 4 && vb[2] > 0 && vb[3] > 0) return { width: vb[2], height: vb[3] };
  const w = parseFloat(el.getAttribute("width") ?? "");
  const h = parseFloat(el.getAttribute("height") ?? "");
  return { width: w > 0 ? w : 800, height: h > 0 ? h : 600 };
}

/** SVG über ein Canvas in PNG umwandeln (Hintergrund passend zum Thema). */
export async function svgToPng(svg: string, scale = 2): Promise<Blob> {
  const { width, height } = svgSize(svg);
  const img = new Image();
  img.decoding = "async";
  img.src = svgDataUrl(svg);
  await img.decode();
  const canvas = document.createElement("canvas");
  const factor = Math.min(scale, 8000 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * factor));
  canvas.height = Math.max(1, Math.round(height * factor));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas nicht verfügbar.");
  ctx.fillStyle = prefersDark() ? "#1c1c1f" : "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("PNG-Export fehlgeschlagen."))), "image/png"));
}

/** Datei im Browser herunterladen. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Dateiname aus einem Titel (ohne Sonderzeichen). */
export function fileBaseName(title: string): string {
  return (
    title
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "grafik"
  );
}
