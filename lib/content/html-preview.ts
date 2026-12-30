/**
 * HTML-Vorschau (docs/komponenten/dateien.md#html-vorschau): welche Dateien sie
 * bekommen und die Antwort beider Endpunkte (/api/files/<id>/vorschau und
 * /s/vorschau/<ticket>). Rechte prüfen die Endpunkte vorher.
 */
import { cspMode, HTML_PREVIEW_HEADERS } from "@/lib/csp";
import { UnsupportedMediaTypeError } from "@/lib/errors";
import { decodeText } from "@/lib/rag/extract";

import { isHtmlFile } from "./mime";

/** Größere HTML-Dateien gibt es nur als Quelltext (Entscheidung des Eigentümers, 30.12.2026). */
export const HTML_PREVIEW_MAX_BYTES = 5 * 1024 * 1024;

type HtmlCandidate = { name: string; size: number };

export function canPreviewHtml(file: HtmlCandidate): boolean {
  return isHtmlFile(file.name) && file.size <= HTML_PREVIEW_MAX_BYTES;
}

/**
 * Was die Seite anbietet. Ohne wirksame Seiten-Richtlinie (CSP_MODE=off oder
 * report-only) fehlt `frame-src 'self'`, und das HTML könnte seinen Rahmen auf
 * eine fremde Adresse lenken — dann keine Vorschau.
 */
export function htmlPreviewOffer(file: HtmlCandidate): "none" | "ok" | "too-large" {
  if (!isHtmlFile(file.name) || cspMode() !== "enforce") return "none";
  return canPreviewHtml(file) ? "ok" : "too-large";
}

/** Einheitlich als UTF-8: Ältere Dateien in Windows-1252 zeigten sonst falsche Umlaute. */
export function htmlPreviewResponse(content: Buffer): Response {
  const html = decodeText(content);
  if (html === null) throw new UnsupportedMediaTypeError("Die Datei enthält Binärdaten.");
  return new Response(html, { headers: HTML_PREVIEW_HEADERS });
}
