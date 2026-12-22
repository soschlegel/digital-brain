/**
 * Text aus einer abgerufenen Zielseite gewinnen (nur im Worker).
 *
 * - Zeichensatz wie im Browser (WHATWG, vereinfacht): BOM vor dem
 *   `charset` der Kopfzeile vor `<meta charset>`/`http-equiv` in den ersten
 *   1024 Bytes; ohne Angabe striktes UTF-8, sonst Windows-1252.
 * - HTML über `htmlparser2` (robust gegen kaputtes Markup, dekodiert
 *   Entities). Titel, Meta-Beschreibung (auch `og:`), sichtbarer Text ohne
 *   Skripte, Stile, Navigation, Kopf-/Fußbereiche, Formulare und versteckte
 *   Elemente. Gibt es `<main>`/`<article>` mit genug Text, zählt nur der.
 * - text/plain direkt; PDF über die vorhandene Extraktion (lib/rag/extract.ts).
 *
 * Das Ergebnis ist FREMDER Text: Er wird nie als HTML eingesetzt. Steuer-
 * zeichen (auch NUL, das Postgres nicht speichert) fliegen raus, die Länge
 * ist begrenzt.
 */
import { Parser } from "htmlparser2";

import type { DocumentMeta } from "@/lib/rag/extract";
import { extractDocument } from "@/lib/rag/extract-safe";

import type { FetchContentType } from "./fetch-http";

/** Obergrenze des gespeicherten Seitentexts (Zeichen). */
export const PAGE_TEXT_MAX = 100_000;
export const PAGE_TITLE_MAX = 300;
export const PAGE_DESCRIPTION_MAX = 1000;

export type PageText = {
  title: string | null;
  description: string | null;
  text: string;
  truncated: boolean;
  /** Eckdaten für die Erstauswertung (lib/insights): fremde Angaben, gekürzt. */
  meta?: PageMeta;
};

/** Website-Name, Veröffentlichung (ISO), Sprache, Autor; bei PDF dessen Metadaten. */
export type PageMeta = { siteName?: string; published?: string; language?: string; author?: string; pdf?: DocumentMeta };

export type PageExtract = { ok: true; page: PageText } | { ok: false; reason: string };

// ---------------------------------------------------------------------------
// Zeichensatz
// ---------------------------------------------------------------------------

function knownEncoding(label: string | null | undefined): string | null {
  if (!label) return null;
  let l = label.trim().toLowerCase();
  // Laut HTML-Standard: UTF-16-Angaben in <meta> bedeuten UTF-8.
  if (l === "utf-16" || l === "utf-16le" || l === "utf-16be") l = "utf-8";
  try {
    return new TextDecoder(l).encoding;
  } catch {
    return null;
  }
}

/** `<meta charset>` bzw. `http-equiv="content-type"` in den ersten 1024 Bytes. */
export function sniffMetaCharset(body: Uint8Array): string | null {
  const head = Buffer.from(body.subarray(0, 1024)).toString("latin1");
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const direct = /\bcharset\s*=\s*["']?\s*([a-z0-9_.:+-]+)/i.exec(tag);
    if (direct) {
      const enc = knownEncoding(direct[1]);
      if (enc) return enc;
    }
  }
  return null;
}

function bomEncoding(body: Uint8Array): { encoding: string; skip: number } | null {
  if (body.length >= 3 && body[0] === 0xef && body[1] === 0xbb && body[2] === 0xbf) return { encoding: "utf-8", skip: 3 };
  if (body.length >= 2 && body[0] === 0xff && body[1] === 0xfe) return { encoding: "utf-16le", skip: 2 };
  if (body.length >= 2 && body[0] === 0xfe && body[1] === 0xff) return { encoding: "utf-16be", skip: 2 };
  return null;
}

/** Dekodiert den Inhalt: BOM > Kopfzeile > Meta (nur HTML) > UTF-8 > Windows-1252. */
export function decodeBody(body: Uint8Array, headerCharset: string | null, isHtml: boolean): { text: string; encoding: string } {
  const bom = bomEncoding(body);
  if (bom) return { text: new TextDecoder(bom.encoding).decode(body.subarray(bom.skip)), encoding: bom.encoding };
  const declared = knownEncoding(headerCharset) ?? (isHtml ? sniffMetaCharset(body) : null);
  if (declared) return { text: new TextDecoder(declared).decode(body), encoding: declared };
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(body), encoding: "utf-8" };
  } catch {
    return { text: new TextDecoder("windows-1252").decode(body), encoding: "windows-1252" };
  }
}

// ---------------------------------------------------------------------------
// Aufräumen
// ---------------------------------------------------------------------------

/** Zeichenklasse aus Code-Bereichen — so stehen keine unsichtbaren Zeichen im Quelltext. */
function charClass(ranges: Array<[number, number]>, suffix = ""): RegExp {
  const hex = (n: number) => `\\u${n.toString(16).padStart(4, "0")}`;
  return new RegExp(`[${ranges.map(([a, b]) => `${hex(a)}-${hex(b)}`).join("")}]${suffix}`, "g");
}

/** Steuer- und unsichtbare Zeichen außer Tab/Zeilenumbruch: C0/C1, DEL, Null-Breite, Zeilen-/Absatztrenner, BOM. */
const INVISIBLE = charClass([
  [0x00, 0x08],
  [0x0b, 0x0c],
  [0x0e, 0x1f],
  [0x7f, 0x9f],
  [0x200b, 0x200b],
  [0x2028, 0x2029],
  [0xfeff, 0xfeff],
]);

/** Leerzeichen-Arten: Leerzeichen, Tab, geschütztes, typografische, schmale, ideografisches. */
const SPACES = charClass(
  [
    [0x20, 0x20],
    [0x09, 0x09],
    [0xa0, 0xa0],
    [0x2000, 0x200a],
    [0x202f, 0x202f],
    [0x205f, 0x205f],
    [0x3000, 0x3000],
  ],
  "+",
);

/** Steuerzeichen raus (außer Tab/Zeilenumbruch), Zeilenenden vereinheitlichen. */
export function cleanText(s: string): string {
  return s.replace(/\r\n?/g, "\n").replace(INVISIBLE, "");
}

/** Leerraum je Zeile zusammenfassen, höchstens eine Leerzeile am Stück. */
function tidy(s: string): string {
  return cleanText(s)
    .split("\n")
    .map((l) => l.replace(SPACES, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function oneLine(s: string | null, max: number): string | null {
  if (!s) return null;
  const t = tidy(s).replace(/\s+/g, " ").trim();
  if (!t) return null;
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** Kürzt an einer Wortgrenze. */
export function capText(s: string, max = PAGE_TEXT_MAX): { text: string; truncated: boolean } {
  if (s.length <= max) return { text: s, truncated: false };
  let cut = s.lastIndexOf(" ", max);
  if (cut < max * 0.9) cut = max;
  return { text: s.slice(0, cut).trimEnd(), truncated: true };
}

// ---------------------------------------------------------------------------
// HTML
// ---------------------------------------------------------------------------

/** Elemente, deren Inhalt nie in den Text kommt. */
const SKIP = new Set([
  "script",
  "style",
  "noscript",
  "template",
  "svg",
  "math",
  "iframe",
  "object",
  "embed",
  "canvas",
  "video",
  "audio",
  "nav",
  "aside",
  "footer",
  "form",
  "button",
  "select",
  "textarea",
  "dialog",
]);
const SKIP_ROLES = new Set(["navigation", "banner", "contentinfo", "search", "dialog", "alert", "menu", "menubar", "toolbar"]);
const BLOCK = new Set([
  "p",
  "div",
  "section",
  "article",
  "main",
  "header",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "table",
  "tr",
  "blockquote",
  "pre",
  "figure",
  "figcaption",
  "address",
  "details",
  "summary",
  "hr",
  "br",
]);
const HEADINGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);
/** Ab so vielen Zeichen gilt <main>/<article> als Hauptinhalt. */
const MAIN_MIN_CHARS = 200;

type Frame = { name: string; skip: boolean; main: boolean; pre: boolean };

/** Titel, Beschreibung und sichtbarer Text einer HTML-Seite. */
export function htmlToPageText(html: string): PageText {
  const stack: Frame[] = [];
  let skipDepth = 0;
  let mainDepth = 0;
  let preDepth = 0;
  let inTitle = false;
  let inArticleOrMain = 0;
  let title = "";
  let titleDone = false;
  const meta: Record<string, string> = {};
  let htmlLang = "";
  let timeDatetime = "";
  const all: string[] = [];
  const main: string[] = [];
  let mainChars = 0;

  const emit = (s: string) => {
    all.push(s);
    if (mainDepth > 0) {
      main.push(s);
      mainChars += s.trim().length;
    }
  };
  const block = (extra = "") => emit(`\n${extra}`);

  const parser = new Parser(
    {
      onopentag(name, attrs) {
        if (name === "title" && !titleDone) inTitle = true;
        if (name === "meta") {
          const key = (attrs.name ?? attrs.property ?? attrs.itemprop ?? "").toLowerCase();
          if (META_KEYS.has(key) && attrs.content && !meta[key]) meta[key] = attrs.content;
        }
        if (name === "html" && attrs.lang && !htmlLang) htmlLang = attrs.lang;
        if (name === "time" && attrs.datetime && inArticleOrMain > 0 && !timeDatetime) timeDatetime = attrs.datetime;
        const role = (attrs.role ?? "").toLowerCase();
        const hidden = "hidden" in attrs || attrs["aria-hidden"] === "true" || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attrs.style ?? "");
        // <header> nur außerhalb von <main>/<article> überspringen: dort steht
        // oft die Überschrift des Beitrags.
        const skip = SKIP.has(name) || name === "head" || SKIP_ROLES.has(role) || hidden || (name === "header" && inArticleOrMain === 0);
        const isMain = name === "main" || name === "article" || role === "main";
        stack.push({ name, skip, main: isMain, pre: name === "pre" });
        if (skip) skipDepth++;
        if (isMain) {
          mainDepth++;
          inArticleOrMain++;
        }
        if (name === "pre") preDepth++;
        if (skipDepth > 0) return;
        if (BLOCK.has(name)) block(name === "li" ? "- " : "");
        if (HEADINGS.has(name)) block();
        if (name === "td" || name === "th") emit(" ");
      },
      ontext(text) {
        if (inTitle) {
          title += text;
          return;
        }
        if (skipDepth > 0) return;
        emit(preDepth > 0 ? text : text.replace(/\s+/g, " "));
      },
      onclosetag(name) {
        if (name === "title" && inTitle) {
          inTitle = false;
          titleDone = true;
        }
        // htmlparser2 schließt implizit geschlossene Elemente selbst — der Stapel bleibt ausgeglichen.
        const frame = stack.pop();
        if (!frame) return;
        const wasSkipped = skipDepth > 0;
        if (frame.skip) skipDepth--;
        if (frame.main) {
          mainDepth--;
          inArticleOrMain--;
        }
        if (frame.pre) preDepth--;
        // br/hr sind leer, Listeneinträge folgen dicht: Der Umbruch kam schon beim Öffnen.
        if (!wasSkipped && BLOCK.has(frame.name) && !["br", "hr", "li"].includes(frame.name)) block();
        if (!wasSkipped && HEADINGS.has(frame.name)) block();
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true, recognizeSelfClosing: true },
  );
  parser.write(html);
  parser.end();

  const chosen = mainChars >= MAIN_MIN_CHARS ? main : all;
  const capped = capText(tidy(chosen.join("")));
  // Veröffentlichung: Meta-Angaben, sonst JSON-LD (Skripte liest der Parser nicht), sonst <time> im Artikel.
  const ld = /"datePublished"\s*:\s*"([^"]{8,40})"/.exec(html)?.[1];
  const published = isoDate(meta["article:published_time"] ?? meta.datepublished ?? meta["citation_publication_date"] ?? meta["dc.date"] ?? meta["dcterms.date"] ?? meta.date ?? ld ?? timeDatetime);
  const siteName = oneLine(meta["og:site_name"] ?? meta["application-name"] ?? null, 200);
  // article:author ist oft eine Adresse (Profilseite) — nur Namen übernehmen.
  const author = oneLine(meta.author ?? meta["article:author"] ?? null, 200);
  const lang = htmlLang.trim();
  const pageMeta: PageMeta = {
    ...(siteName ? { siteName } : {}),
    ...(published ? { published } : {}),
    ...(/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(lang) ? { language: lang.slice(0, 20) } : {}),
    ...(author && !/^https?:/i.test(author) ? { author } : {}),
  };
  return {
    // og:title vor <title>: Der Kopf-Titel trägt oft noch Seitennamen und Rubrik („… | Zeitung – Politik“).
    title: oneLine(meta["og:title"] ?? null, PAGE_TITLE_MAX) ?? oneLine(title, PAGE_TITLE_MAX),
    description: oneLine(meta.description ?? meta["og:description"] ?? meta["twitter:description"] ?? null, PAGE_DESCRIPTION_MAX),
    text: capped.text,
    truncated: capped.truncated,
    ...(Object.keys(pageMeta).length ? { meta: pageMeta } : {}),
  };
}

const META_KEYS = new Set([
  "description",
  "og:description",
  "twitter:description",
  "og:title",
  "og:site_name",
  "application-name",
  "article:published_time",
  "datepublished",
  "citation_publication_date",
  "dc.date",
  "dcterms.date",
  "date",
  "author",
  "article:author",
]);

/** Datum aus fremder Angabe → ISO (nur plausible Jahre); Unsinn = undefined. */
export function isoDate(v: string | undefined): string | undefined {
  if (!v) return undefined;
  const s = v.trim().slice(0, 40);
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return undefined;
  const d = new Date(s);
  const y = d.getUTCFullYear();
  return Number.isNaN(d.getTime()) || y < 1990 || y > 2200 ? undefined : d.toISOString();
}

// ---------------------------------------------------------------------------
// Einstieg
// ---------------------------------------------------------------------------

/** Wertet eine abgerufene Antwort aus. Kein Text = nicht unterstützt (kein Fehler). */
export async function extractPage(body: Buffer, contentType: FetchContentType, charset: string | null): Promise<PageExtract> {
  if (contentType === "application/pdf") {
    const res = await extractDocument(body, { name: "seite.pdf", mimeType: "application/pdf" }).catch(() => ({ ok: false as const, reason: "PDF ließ sich nicht lesen." }));
    if (!res.ok) return { ok: false, reason: res.reason };
    const doc = res.document;
    const raw = doc.format === "pages" ? doc.pages.join("\n\n") : doc.format === "transcript" ? doc.segments.map((s) => s.text).join(" ") : doc.text;
    const capped = capText(tidy(raw));
    if (!capped.text) return { ok: false, reason: "PDF enthält keinen Text." };
    return { ok: true, page: { title: null, description: null, text: capped.text, truncated: capped.truncated || res.truncated, ...(res.meta ? { meta: { pdf: res.meta } } : {}) } };
  }
  const isHtml = contentType !== "text/plain";
  const { text } = decodeBody(body, charset, isHtml);
  if (isHtml) {
    const page = htmlToPageText(text);
    if (!page.text && !page.title && !page.description) return { ok: false, reason: "Die Seite enthält keinen lesbaren Text (vielleicht nur mit JavaScript)." };
    return { ok: true, page };
  }
  const capped = capText(tidy(text));
  if (!capped.text) return { ok: false, reason: "Die Seite ist leer." };
  return { ok: true, page: { title: null, description: null, text: capped.text, truncated: capped.truncated } };
}
