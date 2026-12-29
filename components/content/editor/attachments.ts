/**
 * Anhänge im Notiz-Editor: Bilder/Dateien aus Zwischenablage oder Ziehen
 * landen über den vorhandenen Datei-Dienst (PUT /api/files) als normale
 * Dateien am selben Ort wie die Notiz, Ordner „Notizen-Anhänge“. Im Text
 * steht danach ein Verweis auf die stabile interne Adresse der Datei
 * (/api/files/<id>/content) — Bilder eingebettet, sonstige Dateien als Link.
 * Rechte prüft die Auslieferungsroute wie immer; inline kommen dort nur
 * Rasterbilder (kein SVG).
 *
 * Die Helfer oben sind rein (testbar), `uploadAttachment` braucht den Browser.
 */
import { previewKind } from "@/lib/content/mime";
import { NOTE_ATTACHMENT_FOLDER } from "@/lib/content/names";

import { putFile, UploadError } from "../upload-client";

export const ATTACHMENT_FOLDER = NOTE_ATTACHMENT_FOLDER;

/** Interne, stabile Adresse einer Datei (unabhängig von Ort und Ordner). */
export function fileContentUrl(fileId: string): string {
  return `/api/files/${encodeURIComponent(fileId)}/content`;
}

/** Text für eckige Klammern eines Markdown-Links/-Bilds entschärfen. */
export function escapeLinkText(text: string): string {
  return text.replace(/[\\[\]]/g, (c) => `\\${c}`).replace(/[\r\n]+/g, " ");
}

/** Markdown-Verweis auf eine hochgeladene Datei: Rasterbild eingebettet, sonst Link. */
export function attachmentMarkdown(name: string, fileId: string): string {
  const label = escapeLinkText(name);
  return previewKind(name) === "image" ? `![${label}](${fileContentUrl(fileId)})` : `[${label}](${fileContentUrl(fileId)})`;
}

/** Platzhalter während des Hochladens (eindeutig je Upload, damit er sich ersetzen lässt). */
export function uploadPlaceholder(key: string, name: string): string {
  return `![Wird hochgeladen: ${escapeLinkText(name)}](upload:${key})`;
}

/** Platzhalter wie oben: entschärfter Name, Kennung aus Kleinbuchstaben/Ziffern. */
const PLACEHOLDER_RE = /!\[Wird hochgeladen: ((?:\\.|[^\]\\\r\n])*)\]\(upload:[a-z0-9]{1,16}\)/g;

/**
 * Verwaiste Upload-Platzhalter entfernen. Ein Upload gehört zu genau einem
 * Seitenaufruf des Editors — wurde die Seite währenddessen verlassen, blieb
 * der Platzhalter (automatisch gespeichert) im Text stehen. Beim Öffnen kann
 * kein Upload mehr laufen, also sind alle vorhandenen Platzhalter verwaist.
 * Eine dadurch leere Zeile fällt mit weg. Liefert den bereinigten Text und
 * die Namen der abgebrochenen Uploads.
 */
export function stripOrphanPlaceholders(text: string): { text: string; removed: string[] } {
  const removed: string[] = [];
  const cleaned = text.replace(new RegExp(`^[ \\t]*${PLACEHOLDER_RE.source}[ \\t]*(?:\\r?\\n|$)|${PLACEHOLDER_RE.source}`, "gm"), (_m, a?: string, b?: string) => {
    removed.push((a ?? b ?? "").replace(/\\(.)/g, "$1"));
    return "";
  });
  return { text: cleaned, removed };
}

const TYPE_EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/avif": "avif", "image/bmp": "bmp" };

/**
 * Dateiname für eingefügte Dateien. Bilder aus der Zwischenablage heißen im
 * Browser meist nur „image.png“ — sie bekommen einen Zeitstempel.
 */
export function attachmentName(file: { name: string; type: string }, now = new Date()): string {
  const generic = !file.name || /^image\.(png|jpe?g|gif|webp)$/i.test(file.name);
  if (!generic) return file.name.replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 200);
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `Bild-${stamp}.${TYPE_EXT[file.type] ?? "png"}`;
}

/** „name.ext“ → „name (n).ext“ (bei gleichem Namen im Ordner). */
export function numberedName(name: string, n: number): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`;
}

export type Place = { projectId: string; topicId: string | null };

/**
 * Lädt eine Datei in den Anhang-Ordner des Orts. Gibt es den Namen dort
 * schon (409), wird durchnummeriert.
 */
export async function uploadAttachment(file: File, name: string, place: Place, onProgress: (loaded: number) => void): Promise<{ id: string; name: string }> {
  for (let n = 1; n <= 50; n++) {
    const tryName = n === 1 ? name : numberedName(name, n);
    const params = new URLSearchParams({ projectId: place.projectId, folder: ATTACHMENT_FOLDER, name: tryName });
    if (place.topicId) params.set("topicId", place.topicId);
    try {
      const res = (await putFile(`/api/files?${params.toString()}`, file, onProgress)) as { id?: string; name?: string } | null;
      if (!res?.id) throw new UploadError("Unerwartete Antwort.", 500);
      return { id: res.id, name: res.name ?? tryName };
    } catch (err) {
      if (err instanceof UploadError && err.status === 409) continue;
      throw err;
    }
  }
  throw new UploadError("Kein freier Dateiname gefunden.", 409);
}
