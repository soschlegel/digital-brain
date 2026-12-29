/**
 * Textauszug aus Dateien für die Indexierung.
 *
 * - Text, Markdown, Quelltext: direkt, mit Erkennung der Kodierung (BOM,
 *   UTF-8, sonst Windows-1252) und Binärerkennung.
 * - PDF über `unpdf` (Text je Seite), DOCX über `mammoth` (Überschriften
 *   bleiben als Markdown-Überschriften erhalten).
 * - Alles andere (Bilder, Archive, unbekannte Binärformate) ist „nicht
 *   indexierbar“ — ein normales Ergebnis, kein Fehler.
 */
import { codeLanguage, fileKind } from "@/lib/content/mime";

export type ExtractedDocument =
  | { format: "markdown"; text: string }
  | { format: "text"; text: string }
  | { format: "code"; text: string; language?: string }
  /** Seitenweise (PDF); Seite i = pages[i - 1]. */
  | { format: "pages"; pages: string[] }
  /** Transkript einer Audio-/Videodatei: Abschnitte mit Zeitmarken in Sekunden (lib/transcription). */
  | { format: "transcript"; segments: Array<{ start: number; end: number; text: string }> };

/**
 * Eckdaten aus der Datei selbst (PDF-Metadaten). Fremde Angaben: nur als
 * Text verwenden, Längen sind begrenzt (`cleanMetaText`).
 */
export type DocumentMeta = {
  pageCount?: number;
  title?: string;
  author?: string;
  /** ISO-Zeitpunkt (aus dem PDF-Datumsformat). */
  created?: string;
  modified?: string;
  /** Sprachangabe des Dokuments (z. B. „de-DE“), falls vorhanden. */
  language?: string;
  /** Zeichen der Textebene (PDF) — 0 bei Scans. */
  textChars?: number;
};

export type ExtractResult =
  /** `scan` bei ok: Textebene nur auf wenigen Seiten — die Texterkennung kann den Rest ergänzen. */
  /** `skippedPages` (PDF, kein Scan): so viele Seiten ohne Textebene, die niemand liest — nur für den Hinweis. */
  | { ok: true; document: ExtractedDocument; truncated: boolean; meta?: DocumentMeta; scan?: boolean; emptyPages?: number[]; skippedPages?: number }
  /** `scan`: kein (nennenswerter) Text, aber ein Kandidat für die Texterkennung (PDF ohne Textebene, Bild). */
  | { ok: false; reason: string; scan?: boolean; meta?: DocumentMeta };

/** Eine PDF-Seite mit weniger Zeichen (ohne Leerraum) gilt als leer (typisch: Scan mit Stempel/Kopfzeile). */
export const SCAN_CHARS_PER_PAGE = 25;

/** Obergrenze für den Textauszug je Quelle (Zeichen) — schützt Worker und Index. */
export const MAX_EXTRACT_CHARS = 2_000_000;

/**
 * Wirkt die Byte-Folge binär? NUL-Bytes oder viele Steuerzeichen in den
 * ersten 8 KB. UTF-16 mit BOM gilt als Text.
 */
export function looksBinary(buf: Uint8Array): boolean {
  if (hasUtf16Bom(buf)) return false;
  const n = Math.min(buf.length, 8192);
  if (n === 0) return false;
  let control = 0;
  for (let i = 0; i < n; i++) {
    const b = buf[i];
    if (b === 0) return true;
    // Steuerzeichen außer Tab, LF, CR, FF, ESC
    if (b < 32 && b !== 9 && b !== 10 && b !== 13 && b !== 12 && b !== 27) control++;
  }
  return control / n > 0.1;
}

function hasUtf16Bom(buf: Uint8Array): boolean {
  return buf.length >= 2 && ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff));
}

/**
 * Dekodiert Text: BOM (UTF-8/UTF-16 LE/BE) hat Vorrang, dann striktes UTF-8,
 * sonst Windows-1252 (typisch für ältere Windows-Dateien). Null = binär.
 */
export function decodeText(buf: Uint8Array): string | null {
  if (looksBinary(buf)) return null;
  let text: string;
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    text = new TextDecoder("utf-8").decode(buf.subarray(3));
  } else if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    text = new TextDecoder("utf-16le").decode(buf.subarray(2));
  } else if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    text = new TextDecoder("utf-16be").decode(buf.subarray(2));
  } else {
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
    } catch {
      text = new TextDecoder("windows-1252").decode(buf);
    }
  }
  return normalizeNewlines(text);
}

export function normalizeNewlines(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

function cap(text: string): { text: string; truncated: boolean } {
  return text.length > MAX_EXTRACT_CHARS ? { text: text.slice(0, MAX_EXTRACT_CHARS), truncated: true } : { text, truncated: false };
}

/** Textauszug aus einem Dateiinhalt anhand von Name und MIME-Typ. */
export async function extractFromBuffer(buf: Buffer, meta: { name: string; mimeType: string }): Promise<ExtractResult> {
  const kind = fileKind(meta.name, meta.mimeType);
  switch (kind) {
    case "pdf":
      return extractPdf(buf);
    case "docx":
      return extractDocx(buf);
    case "image":
      return { ok: false, reason: "Bild ohne Textebene.", scan: true };
    case "audio":
    case "video":
      // Durchsuchbar über das Transkript (lib/transcription, Datei-Quelle in lib/content/sources.ts).
      return { ok: false, reason: "Audio und Video werden über ihr Transkript durchsuchbar." };
    case "markdown":
    case "code":
    case "text":
    case "other": {
      const decoded = decodeText(buf);
      if (decoded === null) {
        return { ok: false, reason: kind === "other" ? "Binärformat ohne Textauszug." : "Datei enthält Binärdaten." };
      }
      const { text, truncated } = cap(decoded);
      if (kind === "markdown") return { ok: true, document: { format: "markdown", text }, truncated };
      if (kind === "code") return { ok: true, document: { format: "code", text, language: codeLanguage(meta.name) }, truncated };
      return { ok: true, document: { format: "text", text }, truncated };
    }
  }
}

/** Länge fremder Metadaten-Texte begrenzen, Steuer- und Richtungszeichen entfernen. */
export function cleanMetaText(v: unknown, max = 300): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return undefined;
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** PDF-Datum „D:20261015143000+01'00'“ → ISO; Unsinn → undefined. */
export function parsePdfDate(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const m = /^(?:D:)?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?(Z|[+-]\d{2}'?\d{2}'?)?/.exec(v.trim());
  if (!m) return undefined;
  const [, y, mo = "01", d = "01", h = "00", mi = "00", s = "00", tz] = m;
  let zone = "Z";
  if (tz && tz !== "Z") zone = `${tz.slice(0, 3)}:${tz.replace(/'/g, "").slice(3, 5) || "00"}`;
  const date = new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}${zone}`);
  const year = date.getUTCFullYear();
  if (Number.isNaN(date.getTime()) || year < 1980 || year > 2200) return undefined;
  return date.toISOString();
}

async function extractPdf(buf: Buffer): Promise<ExtractResult> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  let pages: string[];
  const meta: DocumentMeta = {};
  try {
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    try {
      const res = await extractText(pdf, { mergePages: false });
      pages = res.text.map((p) => normalizeNewlines(p));
      meta.pageCount = pdf.numPages;
      try {
        const m = await pdf.getMetadata();
        const info = (m.info ?? {}) as Record<string, unknown>;
        meta.title = cleanMetaText(info.Title);
        meta.author = cleanMetaText(info.Author, 200);
        meta.created = parsePdfDate(info.CreationDate);
        meta.modified = parsePdfDate(info.ModDate);
        meta.language = cleanMetaText(info.Language, 20);
      } catch {
        // Kaputte Metadaten sind kein Grund, den Text zu verwerfen.
      }
    } finally {
      // Je nach pdf.js-Version heißt das Aufräumen destroy oder nur cleanup.
      const p = pdf as unknown as { destroy?: () => Promise<void>; cleanup?: () => Promise<void> };
      await (p.destroy ?? p.cleanup)?.call(p).catch(() => undefined);
    }
  } catch (err) {
    // Der Inhalt liegt vollständig im Speicher (kein Netz, keine Platte):
    // Jeder Fehler von pdf.js liegt an der Datei selbst. Ein Wiederholen
    // änderte nichts — also „nicht indexierbar“ statt eines Job-Fehlers.
    const name = err instanceof Error ? err.name : "";
    const msg = err instanceof Error ? err.message : String(err);
    if (name === "PasswordException" || /password/i.test(msg)) return { ok: false, reason: "PDF ist passwortgeschützt." };
    return { ok: false, reason: "PDF ist beschädigt oder kein gültiges PDF." };
  }
  const textChars = pages.reduce((n, p) => n + p.replace(/\s+/g, "").length, 0);
  meta.textChars = textChars;
  if (pages.every((p) => !p.trim())) return { ok: false, reason: "PDF enthält keinen Text (gescannt?).", scan: true, meta };
  // Meist leere Seiten (z. B. Scan mit einzelnen Textseiten): Die vorhandene
  // Textebene wird indexiert, die Texterkennung darf die leeren Seiten ergänzen.
  // Bei weniger leeren Seiten bleibt es beim Hinweis (Last auf dem NAS, Issue #173).
  const emptyPages = pages.flatMap((p, i) => (p.replace(/\s+/g, "").length < SCAN_CHARS_PER_PAGE ? [i + 1] : []));
  const sparse = pages.length >= 2 && emptyPages.length >= pages.length * 0.8;
  let total = 0;
  let truncated = false;
  const kept: string[] = [];
  for (const p of pages) {
    if (total + p.length > MAX_EXTRACT_CHARS) {
      truncated = true;
      break;
    }
    kept.push(p);
    total += p.length;
  }
  return { ok: true, document: { format: "pages", pages: kept }, truncated, meta, ...(sparse ? { scan: true, emptyPages } : emptyPages.length ? { skippedPages: emptyPages.length } : {}) };
}

async function extractDocx(buf: Buffer): Promise<ExtractResult> {
  const mammoth = (await import("mammoth")).default;
  let res: { value: string };
  try {
    // Bilder nicht als data:-URIs einbetten — sie werden ohnehin verworfen.
    res = await mammoth.convertToHtml(
      { buffer: buf },
      { convertImage: mammoth.images.imgElement(async () => ({ src: "" })) },
    );
  } catch {
    // Wie beim PDF: Der Fehler liegt an der Datei (kein gültiges ZIP/DOCX).
    return { ok: false, reason: "Word-Dokument ist beschädigt oder kein gültiges DOCX." };
  }
  const text = htmlToMarkdownText(res.value);
  if (!text.trim()) return { ok: false, reason: "Dokument enthält keinen Text." };
  const capped = cap(text);
  return { ok: true, document: { format: "markdown", text: capped.text }, truncated: capped.truncated };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/**
 * Wandelt das (wohlgeformte, flache) HTML von mammoth in Markdown-artigen
 * Text: Überschriften → "#", Absätze/Listeneinträge/Tabellenzeilen → eigene
 * Absätze. Reicht für die Zerlegung an Überschriften.
 */
export function htmlToMarkdownText(html: string): string {
  const out = html
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, level: string, inner: string) => `\n\n${"#".repeat(Number(level))} ${inner}\n\n`)
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<\/(p|li|tr|table|ul|ol|blockquote)>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " | ")
    .replace(/<[^>]+>/g, "");
  return decodeEntities(out)
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
