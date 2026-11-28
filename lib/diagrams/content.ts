/**
 * Inhalte von Grafiken: Grenzen, Prüfung und Normalisierung. Rein (ohne
 * Datenbank), damit Dienste, Route-Handler, Tests und der Browser dieselben
 * Regeln nutzen.
 *
 * - Mermaid: Quelltext als Text. Er wird nie als HTML eingesetzt; die
 *   Syntax prüft nur der Browser (Mermaid braucht ein DOM).
 * - Excalidraw: Szene als JSON (Elemente, AppState-Auszug, eingebettete
 *   Bilder). Grob geprüft und auf bekannte AppState-Schlüssel reduziert.
 */
import type { DiagramKind } from "@prisma/client";
import { z } from "zod";

import { ValidationError } from "@/lib/errors";

export const DIAGRAM_KINDS = ["MERMAID", "EXCALIDRAW"] as const satisfies readonly DiagramKind[];

export const TITLE_MAX = 200;
/** Mermaid-Quelltext: Zeichen. */
export const MERMAID_MAX_CHARS = 200_000;
/** Excalidraw-Szene: Bytes des JSON-Texts (eingebettete Bilder zählen mit). */
export const EXCALIDRAW_MAX_BYTES = 15 * 1024 * 1024;
export const EXCALIDRAW_MAX_ELEMENTS = 20_000;
/** Vorschaubild: PNG, Bytes und Kantenlänge. */
export const PREVIEW_MAX_BYTES = 300 * 1024;
export const PREVIEW_MAX_EDGE = 1024;
/** Obergrenze für einen Speichern-Aufruf über HTTP (Inhalt + Vorschau + JSON-Hülle). */
export const SAVE_REQUEST_MAX_BYTES = EXCALIDRAW_MAX_BYTES + 2 * PREVIEW_MAX_BYTES + 64 * 1024;

export const titleSchema = z.string().trim().min(1, "Titel fehlt.").max(TITLE_MAX, `Titel: höchstens ${TITLE_MAX} Zeichen.`);
export const kindSchema = z.enum(DIAGRAM_KINDS);

/** AppState-Schlüssel, die mit der Szene gespeichert werden (Rest ist Sitzungszustand). */
const APP_STATE_KEYS = ["viewBackgroundColor", "gridSize", "gridStep", "gridModeEnabled", "lockedMultiSelections"] as const;

const elementSchema = z
  .object({
    id: z.string().min(1).max(200),
    type: z.string().min(1).max(50),
    isDeleted: z.boolean().optional(),
  })
  .passthrough();

/** Eingebettete Bilder nur als Raster-/SVG-Data-URL; Excalidraw zeichnet sie auf ein Canvas. */
const fileSchema = z
  .object({
    id: z.string().min(1).max(200),
    mimeType: z.string().regex(/^image\/[a-z0-9.+-]+$/, "Eingebettete Datei ist kein Bild."),
    dataURL: z.string().regex(/^data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]*$/, "Eingebettetes Bild ist keine gültige Data-URL."),
    created: z.number().optional(),
  })
  .passthrough();

export const excalidrawSceneSchema = z.object({
  type: z.literal("excalidraw", { message: "Keine Excalidraw-Szene." }),
  version: z.number().int().min(1).max(100).default(2),
  source: z.string().max(500).optional(),
  elements: z.array(elementSchema).max(EXCALIDRAW_MAX_ELEMENTS, `Höchstens ${EXCALIDRAW_MAX_ELEMENTS} Elemente.`),
  appState: z.record(z.string(), z.unknown()).optional(),
  files: z.record(z.string().max(200), fileSchema).optional(),
});
export type ExcalidrawScene = z.infer<typeof excalidrawSceneSchema>;

export const EMPTY_EXCALIDRAW_SCENE = JSON.stringify({ type: "excalidraw", version: 2, source: "digital-brain", elements: [], appState: {}, files: {} });

function byteLength(s: string): number {
  return new TextEncoder().encode(s).length;
}

/** Excalidraw-JSON parsen und prüfen (wirft ValidationError). */
export function parseExcalidrawScene(raw: string): ExcalidrawScene {
  if (byteLength(raw) > EXCALIDRAW_MAX_BYTES) {
    throw new ValidationError(`Zeichnung ist zu groß (höchstens ${EXCALIDRAW_MAX_BYTES / 1024 / 1024} MB).`);
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new ValidationError("Zeichnung ist kein gültiges JSON.");
  }
  const res = excalidrawSceneSchema.safeParse(data);
  if (!res.success) throw new ValidationError(`Zeichnung ungültig: ${res.error.issues[0]?.message ?? "Format"}`);
  return res.data;
}

/**
 * Prüft und normalisiert einen Inhalt. Das Ergebnis wird gespeichert und
 * für „identischer Inhalt → keine neue Version“ verglichen.
 * Mermaid: Zeilenenden vereinheitlicht. Excalidraw: AppState auf bekannte
 * Schlüssel reduziert, neu serialisiert.
 */
export function normalizeDiagramContent(kind: DiagramKind, raw: string): string {
  if (kind === "MERMAID") {
    const text = raw.replace(/\r\n?/g, "\n");
    if (text.length > MERMAID_MAX_CHARS) throw new ValidationError(`Quelltext ist zu lang (höchstens ${MERMAID_MAX_CHARS} Zeichen).`);
    if (text.includes("\u0000")) throw new ValidationError("Quelltext enthält ungültige Zeichen.");
    return text;
  }
  const scene = parseExcalidrawScene(raw);
  const appState: Record<string, unknown> = {};
  for (const key of APP_STATE_KEYS) {
    if (scene.appState && key in scene.appState) appState[key] = scene.appState[key];
  }
  return JSON.stringify({
    type: "excalidraw",
    version: scene.version,
    source: scene.source ?? "digital-brain",
    elements: scene.elements,
    appState,
    files: scene.files ?? {},
  });
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * Prüft ein Vorschaubild: echtes PNG (Signatur + IHDR), Größe und
 * Kantenlänge begrenzt. Ausgeliefert wird es nur als image/png mit nosniff.
 */
export function checkPreviewPng(bytes: Uint8Array): Uint8Array {
  if (bytes.length > PREVIEW_MAX_BYTES) throw new ValidationError("Vorschaubild ist zu groß.");
  if (bytes.length < 33 || PNG_SIGNATURE.some((b, i) => bytes[i] !== b)) throw new ValidationError("Vorschaubild ist kein PNG.");
  const ihdr = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
  if (ihdr !== "IHDR") throw new ValidationError("Vorschaubild ist kein PNG.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (width < 1 || height < 1 || width > PREVIEW_MAX_EDGE || height > PREVIEW_MAX_EDGE) {
    throw new ValidationError("Vorschaubild hat ungültige Abmessungen.");
  }
  return bytes;
}

/** Vorschaubild aus einer Data-URL (data:image/png;base64,…) lesen und prüfen. */
export function previewFromDataUrl(dataUrl: string): Uint8Array {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw new ValidationError("Vorschaubild ist kein PNG.");
  if (m[1].length > Math.ceil((PREVIEW_MAX_BYTES * 4) / 3) + 4) throw new ValidationError("Vorschaubild ist zu groß.");
  return checkPreviewPng(new Uint8Array(Buffer.from(m[1], "base64")));
}
