/**
 * Kleiner, gestreamter Leser für `multipart/form-data` (RFC 7578) — für das
 * Teilen-Ziel der App (Web Share Target). `Request.formData()` hielte den
 * ganzen Rumpf im Speicher; hier gehen Dateien Stück für Stück an eine
 * Senke (Datei auf der Platte), und jede Grenze bricht sofort ab.
 *
 * Rein (keine Dateien, kein Next) und damit direkt testbar
 * (tests/misc/share-multipart.test.ts).
 */
import { ValidationError } from "@/lib/errors";

export type MultipartLimits = {
  /** Rohgröße des ganzen Rumpfs. */
  maxTotalBytes: number;
  /** Je Datei. */
  maxFileBytes: number;
  maxFiles: number;
  /** Je Textfeld (Bytes, UTF-8). */
  maxFieldBytes: number;
  maxFields: number;
};

export type FilePartInfo = { field: string; filename: string; mimeType: string };

/** Senke für den Inhalt einer Datei. `write` darf warten (Gegendruck). */
export type FileSink = {
  write(chunk: Uint8Array): Promise<void>;
  close(): Promise<void>;
};

export type MultipartResult = {
  fields: Array<{ name: string; value: string }>;
  files: Array<FilePartInfo & { size: number }>;
};

/** Eine Grenze wurde überschritten (→ 413). */
export class MultipartLimitError extends ValidationError {
  constructor(message: string) {
    super(message);
    this.name = "MultipartLimitError";
  }
}

/** Grenze aus `Content-Type: multipart/form-data; boundary=…`; null, wenn es kein Formular ist. */
export function multipartBoundary(contentType: string | null | undefined): string | null {
  if (!contentType) return null;
  const [type, ...params] = contentType.split(";");
  if (type.trim().toLowerCase() !== "multipart/form-data") return null;
  for (const p of params) {
    const idx = p.indexOf("=");
    if (idx < 0) continue;
    if (p.slice(0, idx).trim().toLowerCase() !== "boundary") continue;
    let v = p.slice(idx + 1).trim();
    if (v.startsWith('"') && v.endsWith('"') && v.length >= 2) v = v.slice(1, -1);
    // RFC 2046: 1–70 Zeichen aus einem festen Vorrat.
    if (/^[0-9A-Za-z'()+_,\-./:=? ]{1,70}$/.test(v) && !v.endsWith(" ")) return v;
    return null;
  }
  return null;
}

/** Parameter einer `Content-Disposition`-Zeile (name, filename, filename*). */
export function parseDisposition(value: string): { type: string; params: Record<string, string> } {
  const params: Record<string, string> = {};
  const semi = value.indexOf(";");
  const type = (semi < 0 ? value : value.slice(0, semi)).trim().toLowerCase();
  const re = /;\s*([^=;\s]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]*))/g;
  for (const m of value.matchAll(re)) {
    const key = m[1].toLowerCase();
    const raw = m[2] !== undefined ? m[2].replace(/\\(.)/g, "$1") : (m[3] ?? "").trim();
    if (key === "filename*") {
      // RFC 5987: utf-8''<prozentkodiert>
      const ext = /^([^']*)'[^']*'(.*)$/.exec(raw);
      if (ext) {
        try {
          params.filename = decodeURIComponent(ext[2]);
          continue;
        } catch {
          // ungültig → einfachen Wert behalten
        }
      }
      continue;
    }
    if (key === "filename" && params.filename !== undefined) continue;
    params[key] = raw;
  }
  return { type, params };
}

/**
 * Dateiname aus dem Formular: ohne Pfadanteile (manche Browser schicken
 * „C:\…\foto.jpg“), Steuerzeichen raus, gekürzt. Die Prüfung auf erlaubte
 * Namen machen später die Dienste (Transfer bzw. Dateien) selbst.
 */
export function cleanFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  // Chromium kodiert " und Zeilenumbrüche im Formular als %22, %0A, %0D.
  const decoded = base.replace(/%22/g, '"').replace(/%0[AD]/gi, " ");
  return decoded.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 200);
}

const CRLF = Buffer.from("\r\n");
const HEADER_END = Buffer.from("\r\n\r\n");
const MAX_HEADER_BYTES = 8 * 1024;
const MAX_PARTS = 64;
/** Nach einem Fehler höchstens so viel Rest verwerfen, bevor abgebrochen wird. */
const MAX_DRAIN_BYTES = 8 * 1024 * 1024;

type State = "preamble" | "afterDelimiter" | "headers" | "body" | "end";

/**
 * Liest den Rumpf gestreamt. Textfelder kommen gesammelt zurück, Dateien
 * gehen an `openFile` (je Datei eine neue Senke). Bei Überschreitung einer
 * Grenze: `MultipartLimitError`; bei kaputtem Format: `ValidationError`.
 * Leere Dateifelder (ohne Dateinamen und Inhalt) werden übersprungen.
 */
export async function parseMultipart(
  body: ReadableStream<Uint8Array>,
  boundary: string,
  limits: MultipartLimits,
  openFile: (info: FilePartInfo, index: number) => Promise<FileSink>,
): Promise<MultipartResult> {
  // Der erste Trenner steht am Anfang ohne vorangehendes CRLF — mit einem
  // vorangestellten CRLF lässt sich überall nach demselben Muster suchen.
  const delimiter = Buffer.from(`\r\n--${boundary}`);
  const result: MultipartResult = { fields: [], files: [] };
  let buf: Buffer = Buffer.from(CRLF);
  let state = "preamble" as State;
  let total = 0;
  let parts = 0;

  type Current = { kind: "field"; name: string; chunks: Buffer[]; size: number } | { kind: "file"; info: FilePartInfo; sink: FileSink | null; size: number; skip: boolean };
  let current: Current | null = null;

  const startPart = async (headerBlock: string) => {
    parts++;
    if (parts > MAX_PARTS) throw new MultipartLimitError("Zu viele Teile im Formular.");
    let disposition: string | null = null;
    let contentType = "";
    for (const line of headerBlock.split("\r\n")) {
      const idx = line.indexOf(":");
      if (idx < 0) continue;
      const name = line.slice(0, idx).trim().toLowerCase();
      const value = line.slice(idx + 1).trim();
      if (name === "content-disposition") disposition = value;
      else if (name === "content-type") contentType = value;
    }
    if (!disposition) throw new ValidationError("Formularteil ohne Content-Disposition.");
    const { type, params } = parseDisposition(disposition);
    if (type !== "form-data" || params.name === undefined) throw new ValidationError("Ungültiger Formularteil.");
    if (params.filename !== undefined) {
      const info: FilePartInfo = {
        field: params.name,
        filename: cleanFilename(params.filename),
        mimeType: contentType.split(";")[0].trim().toLowerCase() || "application/octet-stream",
      };
      // Leeres Dateifeld (Formular ohne Auswahl): Name leer — erst beim
      // ersten Byte entscheiden, ob es eine Datei ist.
      current = { kind: "file", info, sink: null, size: 0, skip: false };
    } else {
      if (result.fields.length >= limits.maxFields) throw new MultipartLimitError("Zu viele Formularfelder.");
      current = { kind: "field", name: params.name, chunks: [], size: 0 };
    }
  };

  const feed = async (data: Buffer) => {
    const c = current;
    if (!c || data.length === 0) return;
    c.size += data.length;
    if (c.kind === "field") {
      if (c.size > limits.maxFieldBytes) throw new MultipartLimitError("Text ist zu lang.");
      c.chunks.push(data);
      return;
    }
    if (c.size > limits.maxFileBytes) throw new MultipartLimitError(`„${c.info.filename || "Datei"}“ ist zu groß.`);
    if (!c.sink) {
      if (result.files.length >= limits.maxFiles) throw new MultipartLimitError(`Höchstens ${limits.maxFiles} Dateien auf einmal.`);
      c.sink = await openFile(c.info, result.files.length);
      result.files.push({ ...c.info, size: 0 });
    }
    await c.sink.write(data);
  };

  const endPart = async () => {
    const c = current;
    current = null;
    if (!c) return;
    if (c.kind === "field") {
      result.fields.push({ name: c.name, value: Buffer.concat(c.chunks).toString("utf8") });
      return;
    }
    if (c.sink) {
      await c.sink.close();
      result.files[result.files.length - 1].size = c.size;
    }
  };

  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (value) {
        total += value.byteLength;
        if (total > limits.maxTotalBytes) throw new MultipartLimitError("Die geteilten Inhalte sind zu groß.");
        buf = buf.length === 0 ? Buffer.from(value) : Buffer.concat([buf, value]);
      }
      // So weit verarbeiten, wie der Puffer reicht.
      for (;;) {
        if (state === "end") break;
        if (state === "preamble" || state === "body") {
          const idx = buf.indexOf(delimiter);
          if (idx < 0) {
            // Rest behalten, der der Anfang eines Trenners sein könnte.
            const keep = Math.min(buf.length, delimiter.length - 1);
            if (state === "body") await feed(buf.subarray(0, buf.length - keep));
            buf = Buffer.from(buf.subarray(buf.length - keep));
            break;
          }
          if (state === "body") {
            await feed(buf.subarray(0, idx));
            await endPart();
          }
          buf = Buffer.from(buf.subarray(idx + delimiter.length));
          state = "afterDelimiter";
          continue;
        }
        if (state === "afterDelimiter") {
          if (buf.length < 2) break;
          if (buf[0] === 0x2d && buf[1] === 0x2d) {
            state = "end";
            break;
          }
          // Erlaubtes Füllzeichen (Leerzeichen/Tab) vor dem CRLF überspringen.
          const crlf = buf.indexOf(CRLF);
          if (crlf < 0) {
            if (buf.length > 256) throw new ValidationError("Ungültiges Formular.");
            break;
          }
          if (!/^[ \t]*$/.test(buf.subarray(0, crlf).toString("latin1"))) throw new ValidationError("Ungültiges Formular.");
          buf = Buffer.from(buf.subarray(crlf + 2));
          state = "headers";
          continue;
        }
        if (state === "headers") {
          const idx = buf.indexOf(HEADER_END);
          if (idx < 0) {
            if (buf.length > MAX_HEADER_BYTES) throw new ValidationError("Formularteil mit zu langen Kopfzeilen.");
            break;
          }
          if (idx > MAX_HEADER_BYTES) throw new ValidationError("Formularteil mit zu langen Kopfzeilen.");
          await startPart(buf.subarray(0, idx).toString("utf8"));
          buf = Buffer.from(buf.subarray(idx + HEADER_END.length));
          state = "body";
          continue;
        }
      }
      if (state === "end") break;
      if (done) throw new ValidationError("Formular ist unvollständig.");
    }
  } catch (err) {
    // Rest des Rumpfs (begrenzt) lesen und verwerfen: Bricht der Server
    // mitten im Upload ab, sieht der Absender nur „Verbindung
    // zurückgesetzt“ statt der Hinweisseite. Ist noch mehr unterwegs, doch
    // abbrechen — dann zählt der Schutz mehr als die Meldung.
    let drained = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        drained += value.byteLength;
        if (drained > MAX_DRAIN_BYTES) {
          await reader.cancel();
          break;
        }
      }
    } catch {
      // Verbindung schon weg
    }
    throw err;
  } finally {
    reader.releaseLock();
  }
  return result;
}
