/**
 * Aufbereitung der Suchanfrage für die Volltextsuche und Ausschnitte.
 *
 * Die Volltextsuche nutzt die Konfiguration 'simple' (wie der Trigger auf
 * Chunk.tsv) und verknüpft die Wörter mit ODER — natürliche Fragen
 * enthalten selten alle Wörter wörtlich; die Rangfolge (ts_rank_cd) und die
 * Fusion mit der Vektorsuche sortieren das aus. Füllwörter fallen weg.
 */
const STOPWORDS = new Set(
  (
    "der die das den dem des ein eine einer eines einem einen und oder aber ist sind war waren wird werden wie was wer wo " +
    "wann warum welche welcher welches mit von zu zum zur im in am an auf aus bei für über unter nach vor um es ich du er sie wir ihr " +
    "man nicht kein keine auch noch nur so sich mir mich dir dich uns euch hat habe haben hatte gibt kann können soll sollte muss " +
    "the a an and or of to in on at for with is are was were be by as it this that what how why who which do does"
  ).split(" "),
);

/** Suchwörter: klein, nur Buchstaben/Ziffern, ohne Füllwörter, höchstens 24. */
export function queryTokens(query: string): string[] {
  const words = query.toLowerCase().normalize("NFC").match(/[\p{L}\p{N}]+/gu) ?? [];
  const out: string[] = [];
  for (const w of words) {
    if (w.length < 2 || STOPWORDS.has(w) || out.includes(w)) continue;
    out.push(w);
    if (out.length >= 24) break;
  }
  return out;
}

/**
 * tsquery-Text für to_tsquery('simple', $1). Die Wörter bestehen nur aus
 * Buchstaben/Ziffern — Operatoren der tsquery-Syntax können so nicht
 * eingeschleust werden; der Text geht trotzdem als Parameter an Postgres.
 * Ab 4 Zeichen mit Präfixsuche (":*"), damit „Rechnung“ auch „Rechnungen“ trifft.
 */
export function toTsQuery(tokens: readonly string[]): string | null {
  if (tokens.length === 0) return null;
  return tokens.map((t) => (t.length >= 4 ? `${t}:*` : t)).join(" | ");
}

/** Ausschnitt um den ersten Treffer eines Suchworts (sonst der Anfang), ca. `max` Zeichen. */
export function makeSnippet(content: string, tokens: readonly string[], max = 280): string {
  const text = content.replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const lower = text.toLowerCase();
  let pos = -1;
  for (const t of tokens) {
    const i = lower.indexOf(t);
    if (i >= 0 && (pos < 0 || i < pos)) pos = i;
  }
  let start = pos < 0 ? 0 : Math.max(0, pos - Math.floor(max / 3));
  if (start > 0) {
    const sp = text.indexOf(" ", start);
    if (sp > 0 && sp - start < 20) start = sp + 1;
  }
  let end = Math.min(text.length, start + max);
  if (end < text.length) {
    const sp = text.lastIndexOf(" ", end);
    if (sp > start + max / 2) end = sp;
  }
  return `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
}
