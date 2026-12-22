/**
 * Dateinamen und Ordnerpfade. Beide sind reine Anzeige-/Ordnungsdaten in der
 * Datenbank — auf der Platte liegen Dateien nur nach Hash (storage.ts). Die
 * Prüfung hier verhindert trotzdem Unsinn (Steuerzeichen, "..", Schrägstriche
 * im Namen), damit Namen auch beim Herunterladen harmlos bleiben.
 */
import { ValidationError } from "@/lib/errors";

export const NAME_MAX = 200;
export const FOLDER_MAX = 500;

/**
 * Ordner, in den der Notiz-Editor eingefügte Bilder/Dateien lädt (am Ort der
 * Notiz). Das Sammel-Verschieben nimmt Dateien aus diesem Ordner als
 * „Anhänge“ einer Notiz mit (lib/content/move-many.ts).
 */
export const NOTE_ATTACHMENT_FOLDER = "Notizen-Anhänge";
const FORBIDDEN = /[\u0000-\u001f\u007f/\\]/;

/** Prüft und bereinigt einen Dateinamen (ohne Pfad). */
export function normalizeFileName(raw: string): string {
  const name = raw.normalize("NFC").trim();
  if (!name) throw new ValidationError("Dateiname fehlt.");
  if (name.length > NAME_MAX) throw new ValidationError(`Dateiname ist zu lang (höchstens ${NAME_MAX} Zeichen).`);
  if (FORBIDDEN.test(name)) throw new ValidationError("Dateiname darf keine Schrägstriche oder Steuerzeichen enthalten.");
  if (name === "." || name === "..") throw new ValidationError("Ungültiger Dateiname.");
  return name;
}

/**
 * Ordnerpfad "a/b" (ohne führenden/abschließenden Schrägstrich, "" = Wurzel).
 * Akzeptiert auch "\" als Trenner und überzählige Schrägstriche.
 */
export function normalizeFolder(raw: string | null | undefined): string {
  if (!raw) return "";
  const parts = raw
    .normalize("NFC")
    .split(/[/\\]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  for (const p of parts) {
    if (p === "." || p === "..") throw new ValidationError("Ordnerpfad darf weder „.“ noch „..“ enthalten.");
    if (FORBIDDEN.test(p)) throw new ValidationError("Ordnerpfad enthält ungültige Zeichen.");
    if (p.length > NAME_MAX) throw new ValidationError("Ordnername ist zu lang.");
  }
  const folder = parts.join("/");
  if (folder.length > FOLDER_MAX) throw new ValidationError("Ordnerpfad ist zu lang.");
  return folder;
}

/** Unmittelbare Unterordner von `folder` aus einer Liste vorhandener Ordnerpfade. */
export function childFolders(all: Iterable<string>, folder: string): string[] {
  const prefix = folder ? `${folder}/` : "";
  const out = new Set<string>();
  for (const f of all) {
    if (!f || f === folder || !f.startsWith(prefix)) continue;
    out.add(f.slice(prefix.length).split("/")[0]);
  }
  return [...out].sort((a, b) => a.localeCompare(b, "de"));
}

export function extensionOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toLowerCase() : "";
}

/** Content-Disposition mit ASCII-Ersatz und UTF-8-Namen (RFC 6266/5987). */
export function contentDisposition(kind: "inline" | "attachment", name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
