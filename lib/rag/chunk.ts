/**
 * Zerlegen in überlappende Abschnitte (Chunks) für Embeddings.
 *
 * `multilingual-e5-small` verarbeitet höchstens 512 Tokens; deutscher Text
 * braucht grob ein Token je 3–4 Zeichen, Quelltext eher eines je 2–3. Die
 * Zielgrößen bleiben deshalb deutlich darunter (Text ~1200, Code ~1000
 * Zeichen), damit auch der vorangestellte Titel/Überschriftenpfad passt.
 *
 * - Markdown: an Überschriften (außerhalb von Code-Blöcken); jeder Chunk
 *   trägt seinen Überschriftenpfad. Lange Abschnitte weiter an Absätzen.
 * - Code: an Zeilen (bevorzugt an Leerzeilen), Zeilenbereich wird gemerkt.
 * - Sonst: an Absätzen, zu lange Absätze an Sätzen, notfalls an Wörtern.
 * - PDF: je Seite wie Text, Seitennummer wird gemerkt.
 */
import type { ExtractedDocument } from "./extract";

export type TextChunk = {
  content: string;
  /** Überschriftenpfad (Markdown/DOCX), oberste Ebene zuerst. */
  heading?: string[];
  /** 1-basierter Zeilenbereich (Code). */
  lineStart?: number;
  lineEnd?: number;
  /** 1-basierte Seite (PDF). */
  page?: number;
  /** Beginn in Sekunden (Transkript einer Audio-/Videodatei). */
  time?: number;
};

export type ChunkOptions = { target: number; max: number; overlap: number };

export const TEXT_CHUNK: ChunkOptions = { target: 1200, max: 1600, overlap: 200 };
export const CODE_CHUNK = { target: 1000, max: 1400, overlapLines: 4, maxLines: 80 };

export function chunkDocument(doc: ExtractedDocument): TextChunk[] {
  switch (doc.format) {
    case "markdown":
      return chunkMarkdown(doc.text);
    case "code":
      return chunkCode(doc.text);
    case "text":
      return splitText(doc.text).map((content) => ({ content }));
    case "pages":
      return doc.pages.flatMap((p, i) => splitText(p).map((content) => ({ content, page: i + 1 })));
    case "transcript":
      return chunkTranscript(doc.segments);
  }
}

/**
 * Transkript: aufeinanderfolgende Abschnitte zusammenfassen, bis etwa
 * `target` Zeichen erreicht sind. Jeder Chunk merkt sich den Beginn seines
 * ersten Abschnitts — Treffer springen dorthin im Player. Der letzte
 * Abschnitt eines Chunks steht zur Überlappung auch am Anfang des nächsten.
 * Ein einzelner überlanger Abschnitt wird wie Fließtext geteilt (gleiche Zeitmarke).
 */
export function chunkTranscript(segments: ReadonlyArray<{ start: number; text: string }>, opts: ChunkOptions = TEXT_CHUNK): TextChunk[] {
  const out: TextChunk[] = [];
  let parts: Array<{ start: number; text: string }> = [];
  let len = 0;
  // Anzahl der Abschnitte am Anfang von `parts`, die nur zur Überlappung übernommen wurden.
  let carried = 0;
  const flush = () => {
    if (parts.length > carried) {
      out.push({ content: parts.map((p) => p.text).join(" "), time: parts[0].start });
      const last = parts[parts.length - 1];
      parts = last.text.length <= opts.overlap && parts.length > 1 ? [last] : [];
    } else {
      parts = [];
    }
    carried = parts.length;
    len = parts.reduce((n, p) => n + p.text.length + 1, 0);
  };
  for (const seg of segments) {
    const text = seg.text.replace(/\s+/g, " ").trim();
    if (!text) continue;
    if (text.length > opts.max) {
      flush();
      parts = [];
      carried = 0;
      len = 0;
      for (const piece of splitText(text, opts)) out.push({ content: piece, time: seg.start });
      continue;
    }
    if (len + text.length + 1 > opts.max || (len >= opts.target && parts.length > carried)) flush();
    parts.push({ start: seg.start, text });
    len += text.length + 1;
  }
  // Rest ausgeben, sofern er mehr als die Überlappung enthält.
  flush();
  return out;
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

/** Satzgrenzen: Satzzeichen + Leerraum, danach Großbuchstabe/Ziffer/Anführung. */
const SENTENCE_END = /(?<=[.!?…:;])\s+(?=["„“‚'(\[]?[\p{Lu}\p{N}])/u;

function splitLong(unit: string, max: number): string[] {
  if (unit.length <= max) return [unit];
  const sentences = unit.split(SENTENCE_END).filter((s) => s.trim());
  if (sentences.length > 1) return sentences.flatMap((s) => splitLong(s, max));
  // Ein „Satz“ länger als max: an Wortgrenzen, notfalls hart.
  const out: string[] = [];
  let rest = unit;
  while (rest.length > max) {
    let cut = rest.lastIndexOf(" ", max);
    if (cut < max * 0.5) cut = max;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  if (rest) out.push(rest);
  return out;
}

/**
 * Zerlegt Fließtext in Chunks von etwa `target` (höchstens `max`) Zeichen.
 * Aufeinanderfolgende Chunks überlappen um bis zu `overlap` Zeichen (ganze
 * Absätze/Sätze vom Ende des vorigen Chunks, sonst dessen letzte Wörter).
 */
export function splitText(text: string, opts: ChunkOptions = TEXT_CHUNK): string[] {
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  // Platz für die Überlappung lassen, damit kein Chunk über max wächst.
  const units = paragraphs.flatMap((p) => splitLong(p, opts.max - opts.overlap - 4));
  const chunks: string[] = [];
  let current: string[] = [];
  let len = 0;
  let fresh = 0; // Einheiten im aktuellen Chunk, die nicht aus der Überlappung stammen

  const sep = (u: string[]) => u.join("\n\n");
  const flush = () => {
    if (fresh === 0) return;
    chunks.push(sep(current));
    // Überlappung: hintere Einheiten, solange sie in `overlap` passen.
    const tail: string[] = [];
    let tailLen = 0;
    for (let i = current.length - 1; i >= 0; i--) {
      const l = current[i].length + (tail.length ? 2 : 0);
      if (tailLen + l > opts.overlap) break;
      tail.unshift(current[i]);
      tailLen += l;
    }
    if (tail.length === 0 && current.length > 0) {
      const last = current[current.length - 1];
      let piece = last.slice(-opts.overlap);
      const sp = piece.indexOf(" ");
      if (sp > 0 && sp < piece.length - 1) piece = piece.slice(sp + 1);
      if (piece.length < last.length) {
        tail.push(`…${piece}`);
        tailLen = piece.length + 1;
      }
    }
    current = tail;
    len = tailLen;
    fresh = 0;
  };

  for (const u of units) {
    const add = u.length + (current.length ? 2 : 0);
    if (fresh > 0 && len + add > opts.target) flush();
    // Nach dem Leeren darf die Überlappung den neuen Chunk nicht über max treiben.
    if (len + u.length + 2 > opts.max) {
      current = [];
      len = 0;
    }
    current.push(u);
    len += u.length + (current.length > 1 ? 2 : 0);
    fresh++;
  }
  flush();
  return chunks;
}

// ---------------------------------------------------------------------------
// Markdown
// ---------------------------------------------------------------------------

type Section = { heading: string[]; lines: string[] };

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const FENCE = /^\s*(```|~~~)/;

/** Zerlegt Markdown in Abschnitte je Überschrift (Code-Blöcke werden respektiert). */
export function markdownSections(text: string): Section[] {
  const sections: Section[] = [];
  const stack: Array<{ level: number; title: string }> = [];
  let current: Section = { heading: [], lines: [] };
  let fence: string | null = null;
  for (const line of text.split("\n")) {
    const f = FENCE.exec(line);
    if (f) {
      if (fence === null) fence = f[1];
      else if (f[1] === fence) fence = null;
    }
    const h = fence === null && !f ? HEADING.exec(line) : null;
    if (h) {
      sections.push(current);
      const level = h[1].length;
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      stack.push({ level, title: h[2] });
      current = { heading: stack.map((s) => s.title), lines: [line] };
    } else {
      current.lines.push(line);
    }
  }
  sections.push(current);
  return sections.filter((s) => s.lines.some((l) => l.trim()));
}

export function chunkMarkdown(text: string, opts: ChunkOptions = TEXT_CHUNK): TextChunk[] {
  const out: TextChunk[] = [];
  for (const s of markdownSections(text)) {
    const body = s.lines.join("\n").trim();
    // Abschnitte nur aus der Überschrift tragen keinen eigenen Inhalt.
    if (s.heading.length && s.lines.slice(1).every((l) => !l.trim())) continue;
    for (const content of splitText(body, opts)) {
      out.push(s.heading.length ? { content, heading: s.heading } : { content });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Code
// ---------------------------------------------------------------------------

export function chunkCode(text: string, opts = CODE_CHUNK): TextChunk[] {
  // Überlange Zeilen (minifiziert) hart teilen; Zeilennummer bleibt erhalten.
  const lines: Array<{ text: string; no: number }> = [];
  text.split("\n").forEach((t, i) => {
    if (t.length <= opts.max) lines.push({ text: t, no: i + 1 });
    else for (let p = 0; p < t.length; p += opts.max) lines.push({ text: t.slice(p, p + opts.max), no: i + 1 });
  });
  const out: TextChunk[] = [];
  let start = 0;
  while (start < lines.length) {
    // Führende Leerzeilen überspringen
    while (start < lines.length && !lines[start].text.trim()) start++;
    if (start >= lines.length) break;
    let end = start; // exklusiv
    let len = 0;
    let lastBlank = -1;
    while (end < lines.length) {
      const l = lines[end].text.length + 1;
      if (end > start && (len + l > opts.max || end - start >= opts.maxLines)) break;
      len += l;
      if (!lines[end].text.trim()) lastBlank = end;
      end++;
      if (len >= opts.target) break;
    }
    // Lieber an einer Leerzeile in der zweiten Hälfte schneiden.
    if (end < lines.length && lastBlank > start + (end - start) / 2) end = lastBlank + 1;
    const slice = lines.slice(start, end);
    while (slice.length > 1 && !slice[slice.length - 1].text.trim()) slice.pop();
    const content = slice.map((l) => l.text).join("\n").replace(/\s+$/, "");
    if (content.trim()) {
      out.push({ content, lineStart: slice[0].no, lineEnd: slice[slice.length - 1].no });
    }
    if (end >= lines.length) break;
    start = Math.max(start + 1, end - opts.overlapLines);
  }
  return out;
}

/** Text, der eingebettet wird: e5-Präfix, Titel und Überschriftenpfad als Kontext, dann der Inhalt. */
export function passageText(title: string, chunk: TextChunk): string {
  const context = [title, ...(chunk.heading ?? []).filter((h) => h !== title)].filter(Boolean).join(" > ");
  return `passage: ${context ? `${context}\n` : ""}${chunk.content}`;
}
