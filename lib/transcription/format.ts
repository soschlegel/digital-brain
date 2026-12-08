/**
 * Reine Hilfen rund um Transkripte (Browser und Server): Zeitangaben,
 * Absätze aus Abschnitten, Text fürs Kopieren und für Notizen.
 */

/** Ein Abschnitt eines Transkripts; Zeiten in Sekunden ab Beginn der Aufnahme. */
export type TranscriptSegment = { start: number; end: number; text: string };

/** 75 → „1:15“, 3725 → „1:02:05“. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

export type TranscriptParagraph = { start: number; end: number; text: string };

/**
 * Fasst Abschnitte zu Absätzen zusammen: neuer Absatz nach einer Pause
 * (`gapSeconds`) oder wenn der Absatz zu lang wird. Jeder Absatz behält
 * seine Anfangszeit (anklickbare Zeitmarke).
 */
export function paragraphsOf(segments: readonly TranscriptSegment[], opts: { gapSeconds?: number; maxChars?: number } = {}): TranscriptParagraph[] {
  const gap = opts.gapSeconds ?? 2;
  const maxChars = opts.maxChars ?? 500;
  const out: TranscriptParagraph[] = [];
  for (const seg of segments) {
    const text = seg.text.replace(/\s+/g, " ").trim();
    if (!text) continue;
    const last = out[out.length - 1];
    const sentenceEnded = last ? /[.!?…]["“”»]?$/.test(last.text) : false;
    if (last && seg.start - last.end < gap && last.text.length + text.length < maxChars && !(sentenceEnded && last.text.length >= maxChars / 2)) {
      last.text = `${last.text} ${text}`;
      last.end = Math.max(last.end, seg.end);
    } else {
      out.push({ start: seg.start, end: seg.end, text });
    }
  }
  return out;
}

/** Ganzer Text (Absätze durch Leerzeilen getrennt). */
export function transcriptText(segments: readonly TranscriptSegment[]): string {
  return paragraphsOf(segments)
    .map((p) => p.text)
    .join("\n\n");
}

/** Text mit Zeitmarken je Absatz, z. B. für MCP: „[1:15] …“. */
export function transcriptWithTimes(segments: readonly TranscriptSegment[]): string {
  return paragraphsOf(segments)
    .map((p) => `[${formatClock(p.start)}] ${p.text}`)
    .join("\n\n");
}

/**
 * Inhalt einer Notiz aus einem Transkript („Als Notiz übernehmen“). Quelle
 * als fertiger Markdown-Link (Datei heute, später z. B. ein Link mit
 * Untertiteln), Herkunft als Hinweiszeile, dann die Absätze mit Zeitmarke.
 * Höchstens `maxChars` Zeichen (Notizen haben eine Obergrenze).
 */
export function transcriptNoteMarkdown(opts: { sourceLink: string; originLine: string; segments: readonly TranscriptSegment[]; maxChars?: number }): string {
  const max = opts.maxChars ?? 900_000;
  const head = `Transkript von ${opts.sourceLink}\n\n_${opts.originLine}_\n\n`;
  let body = "";
  for (const p of paragraphsOf(opts.segments)) {
    const line = `**[${formatClock(p.start)}]** ${p.text.replace(/([\\`*_[\]<>#])/g, "\\$1")}\n\n`;
    if (head.length + body.length + line.length > max) {
      body += "_[… gekürzt]_\n";
      break;
    }
    body += line;
  }
  return (head + body).trimEnd() + "\n";
}

/** `#t=75` bzw. `#t=75.5` aus der Adresse (Sprung zur Stelle im Player); sonst null. */
export function timeFromHash(hash: string): number | null {
  const m = /^#?t=(\d{1,6}(?:\.\d{1,3})?)$/.exec(hash.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

/** Sprungziel auf der Detailseite einer Datei (Ganzzahl genügt). */
export function timeHash(seconds: number): string {
  return `#t=${Math.max(0, Math.floor(seconds))}`;
}
