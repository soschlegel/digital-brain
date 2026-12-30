/**
 * Dateitypen: MIME aus der Endung, Einordnung für Vorschau, Auslieferung und
 * Indexierung. Der vom Browser gemeldete Typ wird nicht vertraut — er dient
 * nur als Rückfall für unbekannte Endungen und wird dann entschärft.
 */
import { extensionOf } from "./names";

const MARKDOWN = new Set(["md", "markdown", "mdx"]);

/** Quelltext-Endungen → Sprache (für Hervorhebung und Zerlegung an Zeilen). */
export const CODE_LANGUAGES: Record<string, string> = {
  ts: "typescript", tsx: "tsx", js: "javascript", jsx: "jsx", mjs: "javascript", cjs: "javascript",
  py: "python", rb: "ruby", go: "go", rs: "rust", java: "java", kt: "kotlin", kts: "kotlin", scala: "scala",
  c: "c", h: "c", cpp: "cpp", cc: "cpp", hpp: "cpp", cs: "csharp", swift: "swift", php: "php",
  sh: "bash", bash: "bash", zsh: "bash", ps1: "powershell", psm1: "powershell", bat: "bat", cmd: "bat",
  sql: "sql", html: "html", htm: "html", xml: "xml", svg: "xml", css: "css", scss: "scss", less: "less",
  json: "json", jsonc: "json", yaml: "yaml", yml: "yaml", toml: "toml", ini: "ini", env: "dotenv",
  dockerfile: "dockerfile", vue: "vue", svelte: "svelte", lua: "lua", r: "r", dart: "dart", ex: "elixir",
  exs: "elixir", erl: "erlang", hs: "haskell", clj: "clojure", graphql: "graphql", gql: "graphql",
  tf: "hcl", hcl: "hcl", prisma: "prisma", proto: "proto", mmd: "mermaid", tex: "latex", abap: "abap",
};

const TEXT = new Set(["txt", "text", "log", "csv", "tsv", "rst", "adoc", "org", "conf", "cfg", "properties", "srt", "vtt"]);

const IMAGE: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  avif: "image/avif", bmp: "image/bmp", ico: "image/x-icon", tif: "image/tiff", tiff: "image/tiff",
};

/** Bilder, die Browser nicht anzeigen: keine Vorschau, kein Einbetten, nur Download — die Texterkennung liest sie trotzdem. */
const NOT_IN_BROWSER = new Set(["image/tiff"]);

/**
 * Audio und Video (Player auf der Detailseite, Transkription). WhatsApp-
 * Sprachnachrichten sind `.opus` in einem Ogg-Container. `.webm` kann beides
 * sein — es zählt als Video (ein `<video>` spielt auch reinen Ton).
 */
export const AUDIO: Record<string, string> = {
  mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg",
  flac: "audio/flac", aac: "audio/aac", weba: "audio/webm",
};
export const VIDEO: Record<string, string> = {
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska",
};

const OTHER: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  doc: "application/msword", xls: "application/vnd.ms-excel", ppt: "application/vnd.ms-powerpoint",
  odt: "application/vnd.oasis.opendocument.text", zip: "application/zip", gz: "application/gzip",
  tar: "application/x-tar", "7z": "application/x-7z-compressed", svg: "image/svg+xml",
  html: "text/html", htm: "text/html", json: "application/json", xml: "application/xml",
};

export type FileKind = "markdown" | "code" | "text" | "image" | "pdf" | "docx" | "audio" | "video" | "other";

/** Einordnung allein nach Name (und notfalls MIME). */
export function fileKind(name: string, mimeType?: string): FileKind {
  const ext = extensionOf(name);
  const base = name.toLowerCase();
  if (MARKDOWN.has(ext)) return "markdown";
  if (ext === "pdf") return "pdf";
  if (ext === "docx") return "docx";
  if (IMAGE[ext]) return "image";
  if (AUDIO[ext]) return "audio";
  if (VIDEO[ext]) return "video";
  if (CODE_LANGUAGES[ext] || base === "dockerfile" || base === "makefile") return "code";
  if (TEXT.has(ext)) return "text";
  if (mimeType?.startsWith("text/")) return "text";
  return "other";
}

/** Bildtyp aus der Endung, auch wenn der Browser ihn nicht anzeigt (null = kein Bild). */
export function imageContentType(name: string): string | null {
  return IMAGE[extensionOf(name)] ?? null;
}

/** Wie `fileKind`, aber ein Bild, das der Browser nicht anzeigt (TIFF), zählt als „other“ — für Vorschau und Einbetten. */
export function previewKind(name: string, mimeType?: string): FileKind {
  const kind = fileKind(name, mimeType);
  return kind === "image" && NOT_IN_BROWSER.has(imageContentType(name) ?? "") ? "other" : kind;
}

/** HTML-Datei (nur nach Endung, wie bei der Hervorhebung)? Nur für sie gibt es die HTML-Vorschau. */
export function isHtmlFile(name: string): boolean {
  return codeLanguage(name) === "html";
}

export function codeLanguage(name: string): string | undefined {
  const base = name.toLowerCase();
  if (base === "dockerfile") return "dockerfile";
  if (base === "makefile") return "makefile";
  return CODE_LANGUAGES[extensionOf(name)];
}

/** Gespeicherter MIME-Typ: aus der Endung, sonst entschärfter Browserwert. */
export function guessMimeType(name: string, reported?: string | null): string {
  const ext = extensionOf(name);
  if (IMAGE[ext]) return IMAGE[ext];
  if (AUDIO[ext]) return AUDIO[ext];
  if (VIDEO[ext]) return VIDEO[ext];
  if (OTHER[ext]) return OTHER[ext];
  if (MARKDOWN.has(ext)) return "text/markdown";
  if (CODE_LANGUAGES[ext] || TEXT.has(ext)) return ext === "csv" ? "text/csv" : "text/plain";
  const r = (reported ?? "").toLowerCase().split(";")[0].trim();
  if (/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(r) && r.length <= 100) return r;
  return "application/octet-stream";
}

/**
 * Darf der Inhalt im Browser angezeigt werden (inline)? Nur eine enge Liste
 * harmloser Typen: Rasterbilder (kein SVG), PDF, Audio/Video, reiner Text. Alles andere —
 * insbesondere HTML und SVG — nur als Download.
 * Liefert den Content-Type für die Inline-Auslieferung oder null.
 */
export function inlineContentType(name: string, mimeType: string): string | null {
  const kind = previewKind(name, mimeType);
  if (kind === "image") return IMAGE[extensionOf(name)] ?? null;
  if (kind === "pdf") return "application/pdf";
  // Audio/Video für den eingebauten Player (<audio>/<video> mit Range-Anfragen).
  // Medien führen nichts aus; die Antwort trägt zusätzlich die Sandbox-CSP.
  if (kind === "audio") return AUDIO[extensionOf(name)] ?? null;
  if (kind === "video") return VIDEO[extensionOf(name)] ?? null;
  // Text, Markdown und Quelltext (auch .html/.svg!) nur als text/plain.
  if (kind === "text" || kind === "markdown" || kind === "code") return "text/plain; charset=utf-8";
  return null;
}
