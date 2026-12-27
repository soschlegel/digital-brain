"use client";

/**
 * Vorschaubilder für Excalidraw-Zeichnungen im Browser (der Server hat kein
 * Canvas und soll keine schwere Render-Abhängigkeit bekommen).
 *
 * Fehlt die gespeicherte Vorschau (Änderung über MCP, Wiederherstellen),
 * zeichnet der Browser des nächsten Betrachters sie selbst. Wer Schreibrecht
 * hat, speichert sie über PUT /api/grafiken/<id>/vorschau — der Server nimmt
 * sie nur für genau die gezeichnete Version und nur, solange noch keine da
 * ist (keine neue Version, kein Ereignis, also keine Schleife über die
 * Live-Aktualisierung). Je Grafik und Version wird höchstens einmal je
 * Seitenaufruf gezeichnet bzw. gespeichert.
 */
import { PREVIEW_MAX_BYTES } from "@/lib/diagrams/limits";

// Schriften aus der eigenen App statt vom CDN (wie im Editor).
if (typeof window !== "undefined") {
  (window as unknown as { EXCALIDRAW_ASSET_PATH?: string }).EXCALIDRAW_ASSET_PATH = "/api/excalidraw-assets/";
}

/** Längste Kante des Vorschaubilds (wie beim Speichern im Editor). */
export const PREVIEW_EDGE = 480;

type Scene = { elements: unknown[]; appState: Record<string, unknown>; files: Record<string, unknown> };

export function parseScene(content: string): Scene {
  try {
    const data = JSON.parse(content) as Partial<Scene>;
    return { elements: Array.isArray(data.elements) ? data.elements : [], appState: data.appState ?? {}, files: data.files ?? {} };
  } catch {
    return { elements: [], appState: {}, files: {} };
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** PNG der sichtbaren Elemente oder null (leere Zeichnung). `edge`: längste Kante, `scale`: Vergrößerung kleiner Zeichnungen (Schärfe). */
export async function renderScenePng(scene: Scene, { edge = PREVIEW_EDGE, scale }: { edge?: number; scale?: number } = {}): Promise<Blob | null> {
  const live = scene.elements.filter((e) => !(e as { isDeleted?: boolean }).isDeleted);
  if (live.length === 0) return null;
  const mod = await import("@excalidraw/excalidraw");
  return mod.exportToBlob({
    elements: live as never,
    appState: { ...scene.appState, exportBackground: true, exportWithDarkMode: false, ...(scale ? { exportScale: scale } : {}) } as never,
    files: scene.files as never,
    mimeType: "image/png",
    maxWidthOrHeight: edge,
  });
}

/** Fehlende Vorschau speichern (nur mit Schreibrecht sinnvoll; der Server prüft). */
export async function storeMissingPreview(diagramId: string, version: number, png: Blob): Promise<boolean> {
  if (png.size > PREVIEW_MAX_BYTES) return false;
  try {
    const res = await fetch(`/api/grafiken/${encodeURIComponent(diagramId)}/vorschau`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ version, preview: await blobToDataUrl(png) }),
    });
    if (!res.ok) return false;
    return Boolean(((await res.json()) as { stored?: boolean }).stored);
  } catch {
    return false;
  }
}

// --- Warteschlange: eine Zeichnung nach der anderen (Excalidraw ist schwer) ---
let queue: Promise<unknown> = Promise.resolve();
const done = new Map<string, Promise<Blob | null>>();

/**
 * Lädt den aktuellen Stand, zeichnet ihn und speichert die Vorschau, wenn
 * `store` gesetzt ist. Dieselbe Grafik/Version wird je Seitenaufruf nur
 * einmal bearbeitet (auch wenn die Liste sich live neu aufbaut).
 */
export function previewFor(diagramId: string, version: number, store: boolean): Promise<Blob | null> {
  const key = `${diagramId}:${version}`;
  const existing = done.get(key);
  if (existing) return existing;
  const job = queue.then(async () => {
    const res = await fetch(`/api/grafiken/${encodeURIComponent(diagramId)}`, { cache: "no-store", credentials: "same-origin" });
    if (!res.ok) throw new Error(`Grafik nicht geladen (${res.status}).`);
    const data = (await res.json()) as { kind?: string; version?: number; hasPreview?: boolean; content?: string };
    if (data.kind !== "EXCALIDRAW" || typeof data.content !== "string") return null;
    const png = await renderScenePng(parseScene(data.content));
    if (png && store && !data.hasPreview && typeof data.version === "number") await storeMissingPreview(diagramId, data.version, png);
    return png;
  });
  // Fehler einer Zeichnung halten die Warteschlange nicht an.
  queue = job.catch(() => undefined);
  done.set(key, job);
  return job;
}
