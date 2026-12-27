/**
 * Erstauswertung ohne KI (Issue #61): Kurzauszug, Stichworte, Sprache,
 * Lesedauer, Termine, Geldbeträge und IBANs — rein regelbasiert, ohne
 * Datenbank, ohne Netz. Läuft im Worker nach dem Textauszug und ist bewusst
 * schlicht: lieber nichts als Unsinn.
 *
 * Grenzen: Ausgewertet werden höchstens `ANALYZE_MAX_CHARS` Zeichen vom
 * Anfang (die Laufzeit bleibt so unter einigen zehn Millisekunden, auch bei
 * einem 1000-Seiten-PDF), Termine nur aus den ersten `MAX_DATE_LINES` Zeilen.
 */
import { createHash } from "node:crypto";

import { findDates, type DateHit } from "@/lib/dates/parse";

/**
 * Stand der Regeln. Erhöhen, wenn sich das Ergebnis für denselben Text
 * ändert — der Bestandslauf (lib/insights/backfill.ts) wertet dann neu aus.
 * Das gilt auch für Regeln außerhalb dieser Datei, vor allem die
 * Datumserkennung (lib/dates). `tests/insights/rules-version.test.ts` hält
 * das Ergebnis fester Beispieltexte je Stand fest und schlägt sonst an.
 *
 * - 1: erste Fassung
 * - 2: Daten ohne Jahr bis 90 Tage vor dem Bezugstag und Daten nach „Stand“,
 *   „erledigt“ … sind vergangen (lib/dates, 22.12.2026)
 */
export const RULES_VERSION = 2;

/** Höchstens so viel Text vom Anfang wird ausgewertet. */
export const ANALYZE_MAX_CHARS = 150_000;
const MAX_DATE_LINES = 3000;
export const MAX_DATES = 10;
export const MAX_AMOUNTS = 20;
export const MAX_IBANS = 10;
export const MAX_KEYWORDS = 6;
/** Wörter je Minute für die Lesedauer. */
export const WORDS_PER_MINUTE = 200;

export type Language = "de" | "en";

export type FoundAmount = { text: string; currency: string; value: number };

export type FoundDate = {
  /** Schlüssel des Merkers (`text:<16 hex>`), stabil für dieselbe Zeile und Textstelle. */
  key: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  allDay: boolean;
  deadline: boolean;
  /** Titelvorschlag (Zeile ohne Zeitangabe, sonst Titel der Quelle). */
  title: string;
  /** Erkannte Textstelle. */
  text: string;
  /** Die Zeile (gekürzt). */
  excerpt: string;
};

export type TextAnalysis = {
  summary: string | null;
  keywords: string[];
  language: Language | null;
  words: number;
  readingMinutes: number;
  amounts: FoundAmount[];
  ibans: string[];
  dates: FoundDate[];
};

// ---------------------------------------------------------------------------
// Wörter
// ---------------------------------------------------------------------------

// Häufige Funktionswörter (klein). Sie zählen für die Spracherkennung und
// sind nie Stichworte.
const STOP_DE = new Set(
  `aber alle allem allen aller alles als also am an ander andere anderem anderen anderer anderes auch auf aus bei beim bin bis bist da dabei dadurch daher damit dann darauf darin darum das dass dein deine dem den denn der deren des deshalb dessen die dies diese diesem diesen dieser dieses doch dort du durch ein eine einem einen einer eines einige er es etwa euch euer für gegen gewesen hab habe haben hat hatte hatten hier hin hinter ich ihm ihn ihnen ihr ihre ihrem ihren ihrer im in ist ja jede jedem jeden jeder jedes jetzt kann kein keine keinem keinen keiner können könnte machen man manche mehr mein meine mit muss musste nach nicht nichts noch nun nur ob oder ohne schon sehr sein seine seinem seinen seiner seit sich sie sind so solche soll sollte sondern sonst über um und uns unser unsere unter viel vom von vor wann war waren warum was weil welche welchem welchen welcher welches wenn wer werde werden wie wieder will wir wird wo wurde wurden zu zum zur zwar zwischen sowie bzw usw etc ab per pro neu neue neuen neuer neues mehr weitere weiteren sowohl jedoch beim worden wäre wären hätte hätten kann können muss müssen darf dürfen gibt geben gab immer bereits dabei dazu daran davon wegen trotz ihres eines einem selbst gut ganz rund z.b sei seien uhr tag tage jahr jahre jahren`.split(
    /\s+/,
  ),
);
const STOP_EN = new Set(
  `a about above after again against all also am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers herself him himself his how i if in into is it its itself just me more most my myself no nor not now of off on once only or other our ours ourselves out over own same she should so some such than that the their theirs them themselves then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your yours yourself yourselves new may might must shall also one two get got use used using via per etc`.split(
    /\s+/,
  ),
);

/** Wörter mit Buchstaben (auch Bindestrich-Komposita), ohne reine Zahlen. */
const WORD_RE = /\p{L}[\p{L}\p{N}]*(?:-\p{L}[\p{L}\p{N}]*)*/gu;

export function wordsOf(text: string): string[] {
  return text.match(WORD_RE) ?? [];
}

/** Deutsch oder Englisch nach Funktionswörtern; unklar = null. */
export function detectLanguage(text: string): Language | null {
  let de = 0;
  let en = 0;
  let n = 0;
  for (const m of text.matchAll(WORD_RE)) {
    if (++n > 3000) break;
    const w = m[0].toLowerCase();
    if (STOP_DE.has(w)) de++;
    if (STOP_EN.has(w)) en++;
  }
  if (de + en < 5) return null;
  if (de >= en * 1.5) return "de";
  if (en >= de * 1.5) return "en";
  return null;
}

export function readingMinutes(words: number): number {
  return words <= 0 ? 0 : Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

// ---------------------------------------------------------------------------
// Sätze und Kurzauszug
// ---------------------------------------------------------------------------

const ABBREV = /(?:\b(?:z|d|u|o|s|v|i|e|ca|bzw|usw|etc|vgl|nr|dr|prof|str|st|abs|art|ggf|inkl|zzgl|evtl|max|min|mio|mrd|tel|mr|mrs|ms|no|vs|fig|bspw|sog|ff|jh|jhd)\.|\b\p{Lu}\.|\d\.)$/iu;
/** Typische Rahmentexte von Webseiten und Formularen — kein Inhalt. */
const BOILERPLATE = /cookie|javascript|newsletter|datenschutz(?:erklärung|hinweis)|privacy policy|all rights reserved|alle rechte vorbehalten|©|copyright|anmelden|einloggen|log ?in|sign (?:in|up)|registrier|akzeptier|zustimm|accept all|abonnier|subscribe|teilen auf|share on|weiterlesen|read more|zum inhalt springen|skip to/i;

/** Blöcke aus Absätzen: Zeilen eines Absatzes zusammengefügt; Überschriften, Listen und Tabellen getrennt. */
function proseBlocks(text: string): string[] {
  const out: string[] = [];
  for (const para of text.split(/\n\s*\n/)) {
    let cur: string[] = [];
    const flush = () => {
      if (cur.length) out.push(cur.join(" "));
      cur = [];
    };
    for (const raw of para.split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      // Überschrift, Listeneintrag, Tabellenzeile: eigener Block, nie Teil eines Satzes.
      if (/^(?:#{1,6}\s|[-*•–]\s|\d+[.)]\s|\|)/.test(line)) {
        flush();
        out.push(line);
        continue;
      }
      // Silbentrennung am Zeilenende (PDF): „Ver-\nwaltung“ → „Verwaltung“.
      if (cur.length && /\p{Ll}-$/u.test(cur[cur.length - 1]) && /^\p{Ll}/u.test(line)) {
        cur[cur.length - 1] = cur[cur.length - 1].slice(0, -1) + line;
        continue;
      }
      cur.push(line);
    }
    flush();
  }
  return out;
}

/** Zerlegt einen Block in Sätze; Abkürzungen („z. B.“, „Dr.“, „1.“) trennen nicht. */
export function splitSentences(block: string): string[] {
  const parts = block.replace(/\s+/g, " ").split(/(?<=[.!?…])\s+(?=["„“‚'(\[]?[\p{Lu}\p{N}])/u);
  const out: string[] = [];
  for (const p of parts) {
    if (out.length && ABBREV.test(out[out.length - 1])) out[out.length - 1] += ` ${p}`;
    else out.push(p);
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

/** Taugt der Satz für den Kurzauszug? Ganzer Satz, genug Wörter, überwiegend Buchstaben, kein Rahmentext. */
export function isMeaningfulSentence(s: string): boolean {
  if (s.length < 40 || s.length > 400) return false;
  if (!/[.!?…]["“”')\]]?$/.test(s)) return false;
  // Satzanfang: Großbuchstabe, Ziffer oder Anführung — sonst ein Bruchstück (z. B. umbrochene Zeile).
  if (!/^["„“‚'(]?[\p{Lu}\p{N}]/u.test(s)) return false;
  if (/^(?:#|[-*•|])/.test(s)) return false;
  const words = wordsOf(s);
  if (words.length < 6) return false;
  const compact = s.replace(/\s+/g, "");
  const letters = (compact.match(/\p{L}/gu) ?? []).length;
  if (letters / compact.length < 0.7) return false;
  // Überwiegend Großbuchstaben (Kopfzeilen, Stempel) oder Adressen/Links.
  const upper = (compact.match(/\p{Lu}/gu) ?? []).length;
  if (upper / letters > 0.4) return false;
  if (/https?:\/\/|www\.|@\S+\./i.test(s)) return false;
  return !BOILERPLATE.test(s);
}

/**
 * Kurzauszug: die ersten aussagekräftigen Sätze (höchstens drei bzw. rund
 * 450 Zeichen). Bei Dokumenten und Artikeln steht das Wesentliche meist vorn.
 */
export function leadSummary(text: string, opts: { title?: string | null; maxChars?: number } = {}): string | null {
  const max = opts.maxChars ?? 450;
  const title = opts.title?.trim().toLowerCase() ?? "";
  const picked: string[] = [];
  let len = 0;
  let seen = 0;
  for (const block of proseBlocks(text)) {
    for (const s of splitSentences(block)) {
      // Nur in den ersten Sätzen suchen: was weit hinten steht, ist kein „Anfang“.
      if (++seen > 80) break;
      if (!isMeaningfulSentence(s)) continue;
      if (title && s.toLowerCase() === title) continue;
      if (picked.includes(s)) continue;
      if (picked.length && len + s.length + 1 > max) return picked.join(" ");
      picked.push(s);
      len += s.length + 1;
      if (picked.length >= 3 || len >= max * 0.8) return picked.join(" ");
    }
    if (seen > 80) break;
  }
  return picked.length ? picked.join(" ") : null;
}

// ---------------------------------------------------------------------------
// Stichworte
// ---------------------------------------------------------------------------

/**
 * Kennzeichnende Begriffe: häufige Wörter ohne Funktionswörter, gewichtet
 * nach Länge, Großschreibung mitten im Satz (deutsche Substantive, Namen) und
 * Vorkommen im Titel. Ähnliche Formen („Vertrag“, „Vertrags“) zählen zusammen.
 */
export function keywordsOf(text: string, opts: { title?: string | null; max?: number } = {}): string[] {
  type Entry = { count: number; capitalized: number; forms: Map<string, number> };
  const stats = new Map<string, Entry>();
  let total = 0;
  for (const m of text.matchAll(WORD_RE)) {
    const w = m[0];
    total++;
    const isAcronym = /^\p{Lu}{2,6}\d*$/u.test(w);
    if (w.length < 4 && !isAcronym) continue;
    const key = w.toLowerCase();
    if (STOP_DE.has(key) || STOP_EN.has(key)) continue;
    // Großschreibung nach einem Satzende zählt nicht als Hinweis auf ein Substantiv.
    const before = text.slice(Math.max(0, (m.index ?? 0) - 3), m.index ?? 0);
    const sentenceStart = (m.index ?? 0) === 0 || /[.!?:\n]\s*$/.test(before);
    let e = stats.get(key);
    if (!e) stats.set(key, (e = { count: 0, capitalized: 0, forms: new Map() }));
    e.count++;
    if (/^\p{Lu}/u.test(w) && !sentenceStart) e.capitalized++;
    e.forms.set(w, (e.forms.get(w) ?? 0) + 1);
  }
  if (stats.size === 0) return [];
  const titleWords = new Set(wordsOf(opts.title ?? "").map((w) => w.toLowerCase()));
  const minCount = total < 150 ? 1 : 2;

  // Ähnliche Formen zusammenlegen: gemeinsamer Anfang (≥ 5 Zeichen), höchstens 3 Zeichen Unterschied.
  const keys = [...stats.keys()].sort((a, b) => a.length - b.length || a.localeCompare(b));
  const merged = new Map<string, Entry>();
  for (const k of keys) {
    const e = stats.get(k)!;
    const base = [...merged.keys()].find((b) => b.length >= 5 && k.startsWith(b) && k.length - b.length <= 3);
    if (base) {
      const t = merged.get(base)!;
      t.count += e.count;
      t.capitalized += e.capitalized;
      for (const [f, n] of e.forms) t.forms.set(f, (t.forms.get(f) ?? 0) + n);
    } else merged.set(k, { count: e.count, capitalized: e.capitalized, forms: new Map(e.forms) });
  }

  const scored = [...merged.entries()]
    .filter(([, e]) => e.count >= minCount)
    .map(([k, e]) => {
      const capRatio = e.capitalized / e.count;
      const score = e.count * Math.min(1.6, 0.6 + k.length / 10) * (1 + capRatio) * (titleWords.has(k) ? 2 : 1);
      // Anzeigeform: die häufigste Schreibweise; bei Gleichstand die kürzeste (Grundform).
      const form = [...e.forms.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
      return { form, score, count: e.count };
    })
    .sort((a, b) => b.score - a.score || b.count - a.count || a.form.localeCompare(b.form));
  return scored.slice(0, opts.max ?? MAX_KEYWORDS).map((s) => s.form);
}

// ---------------------------------------------------------------------------
// Geldbeträge
// ---------------------------------------------------------------------------

const NUM = String.raw`\d{1,3}(?:[.  ']\d{3})+(?:[.,]\d{1,2})?|\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:[.,]\d{1,2})?`;
const CUR_BEFORE = String.raw`€|EUR|US\$|USD|\$|£|GBP|CHF`;
const CUR_AFTER = String.raw`€|EUR|Euro|USD|US-Dollar|Dollar|£|GBP|CHF|Franken`;
const AMOUNT_RE = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:(${CUR_BEFORE})\s?(${NUM})(?:,[-–]{1,2})?|(${NUM})(?:,[-–]{1,2})?\s?(${CUR_AFTER}))(?![\p{L}\p{N}])`,
  "gu",
);

const CURRENCY: Record<string, string> = { "€": "EUR", eur: "EUR", euro: "EUR", "us$": "USD", usd: "USD", $: "USD", dollar: "USD", "us-dollar": "USD", "£": "GBP", gbp: "GBP", chf: "CHF", franken: "CHF" };

/** Zahl aus deutscher oder englischer Schreibweise („1.234,56“, „1,234.56“, „12,-“). */
export function parseAmount(raw: string): number | null {
  const s = raw.replace(/[  ']/g, "");
  let norm: string;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma >= 0 && lastDot >= 0) {
    norm = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lastComma >= 0) {
    // „1,234“ (englisch, Tausender) vs. „12,50“ (deutsch, Dezimal)
    norm = /^\d{1,3}(?:,\d{3})+$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
  } else if (lastDot >= 0) {
    norm = /\.\d{3}$/.test(s) ? s.replace(/\./g, "") : s;
  } else norm = s;
  const n = Number(norm);
  return Number.isFinite(n) ? n : null;
}

export function findAmounts(text: string, max = MAX_AMOUNTS): FoundAmount[] {
  const out: FoundAmount[] = [];
  for (const m of text.matchAll(AMOUNT_RE)) {
    const cur = CURRENCY[(m[1] ?? m[4] ?? "").toLowerCase()];
    const value = parseAmount(m[2] ?? m[3] ?? "");
    if (!cur || value === null || value <= 0) continue;
    if (out.some((a) => a.currency === cur && a.value === value)) continue;
    out.push({ text: m[0].replace(/\s+/g, " ").trim(), currency: cur, value });
    if (out.length >= max) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// IBAN
// ---------------------------------------------------------------------------

/** Länge der IBAN je Land (Auswahl: Europa und Nachbarn, SEPA). */
const IBAN_LENGTH: Record<string, number> = {
  AD: 24, AT: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18, EE: 20, ES: 24, FI: 18, FR: 27, GB: 22, GI: 23, GR: 27, HR: 21, HU: 28, IE: 22,
  IS: 26, IT: 27, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MT: 31, NL: 18, NO: 15, PL: 28, PT: 25, RO: 24, SE: 24, SI: 19, SK: 24, SM: 27, VA: 22, TR: 26, UA: 29,
};

/** Prüfziffer nach ISO 13616 (mod 97 = 1). */
export function isValidIban(iban: string): boolean {
  const s = iban.toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(s) || IBAN_LENGTH[s.slice(0, 2)] !== s.length) return false;
  const moved = s.slice(4) + s.slice(0, 4);
  let rest = 0;
  for (const ch of moved) {
    const v = ch >= "A" ? ch.charCodeAt(0) - 55 : ch.charCodeAt(0) - 48;
    rest = v >= 10 ? (rest * 100 + v) % 97 : (rest * 10 + v) % 97;
  }
  return rest === 1;
}

/** IBAN in Vierergruppen (Anzeige). */
export function formatIban(iban: string): string {
  return iban.replace(/(.{4})(?=.)/g, "$1 ");
}

export function findIbans(text: string, max = MAX_IBANS): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?<![A-Za-z0-9])([A-Z]{2})(\d{2})/g)) {
    const len = IBAN_LENGTH[m[1]];
    if (!len) continue;
    // Zeichen einsammeln, einzelne Leerzeichen (Vierergruppen) überspringen.
    let iban = m[0];
    let i = (m.index ?? 0) + 4;
    while (iban.length < len && i < text.length) {
      const c = text[i];
      if (/[A-Za-z0-9]/.test(c)) iban += c.toUpperCase();
      else if (c !== " " || text[i + 1] === " ") break;
      i++;
    }
    if (iban.length !== len || /[A-Za-z0-9]/.test(text[i] ?? "")) continue;
    if (isValidIban(iban) && !out.includes(iban)) out.push(iban);
    if (out.length >= max) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Termine
// ---------------------------------------------------------------------------

const MONTH_WORD = "jan|feb|mär|maer|mrz|apr|mai|jun|jul|aug|sep|okt|nov|dez";
/** Nur ausdrückliche Kalenderdaten — „morgen“ oder „Freitag“ in einem Dokument beziehen sich auf einen unbekannten Tag. */
const ABSOLUTE_DATE = new RegExp(String.raw`\d{1,2}\.\s?\d{1,2}\.|\d{4}-\d{2}-\d{2}|\d{1,2}\.\s?(?:${MONTH_WORD})`, "i");

function norm(s: string): string {
  return s.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
}

/** Schlüssel wie bei Notizen (`text:` + 16 Hex-Zeichen aus Zeile und Textstelle). */
export function dateKey(line: string, hitText: string): string {
  return `text:${createHash("sha256").update(`${norm(line)}|${norm(hitText)}`).digest("hex").slice(0, 16)}`;
}

function excerptOf(line: string): string {
  const s = line.replace(/\s+/g, " ").trim();
  return s.length > 300 ? `${s.slice(0, 299)}…` : s;
}

/** Zeilen, in denen Termine gesucht werden. Lange Zeilen (ganze Absätze, z. B. aus Webseiten) satzweise: Titel und Auszug bleiben kurz. */
function dateLines(text: string): string[] {
  return text
    .split("\n")
    .slice(0, MAX_DATE_LINES)
    .flatMap((l) => (l.length > 200 ? splitSentences(l) : [l]));
}

/**
 * Bearbeitete Termine (eingetragen oder „Kein Termin“) über eine
 * Neuauswertung retten: Erkennt die Regel eine Angabe nicht mehr, deren Zeile
 * noch im Text steht, bleibt der bisherige Eintrag. Sonst verschwände der
 * Hinweis „Im Kalender“ samt Link zum Termin, obwohl der Termin dort steht,
 * und ein verworfener Tag käme als KI-Vorschlag wieder (gleiche Tage zeigt
 * nur die Regel). `marked`: bisherige Termine mit Merker.
 */
export function keepMarkedDates(text: string, fresh: readonly FoundDate[], marked: readonly FoundDate[]): FoundDate[] {
  const missing = marked.filter((m) => !fresh.some((f) => f.key === m.key));
  if (missing.length === 0) return [...fresh];
  const lines = dateLines(text.slice(0, ANALYZE_MAX_CHARS)).filter((l) => /\d/.test(l));
  return [...fresh, ...missing.filter((m) => lines.some((l) => dateKey(l, m.text) === m.key))];
}

/**
 * Termine aus dem Text eines Dokuments oder einer Seite: nur Zeilen mit
 * einem ausdrücklichen Datum, Bezug für fehlende Jahreszahlen ist
 * `reference` (Entstehung des Dokuments). Gleiche Termine nur einmal.
 */
export function findDocumentDates(text: string, opts: { reference: Date; fallbackTitle: string; max?: number }): FoundDate[] {
  const out: FoundDate[] = [];
  const max = opts.max ?? MAX_DATES;
  const lines = dateLines(text);
  for (let i = 0; i < lines.length && out.length < max; i++) {
    const line = lines[i];
    if (!/\d/.test(line) || line.length > 2000) continue;
    let hits: DateHit[];
    try {
      hits = findDates(line, { reference: opts.reference, max: 3 });
    } catch {
      continue;
    }
    for (const h of hits) {
      if (!ABSOLUTE_DATE.test(h.text)) continue;
      const t = h.title.replace(/\s+/g, " ").trim();
      const title = (t.length >= 3 && /\p{L}{2}/u.test(t) ? t : opts.fallbackTitle).slice(0, 200);
      if (out.some((o) => o.date === h.date && o.startTime === (h.startTime ?? null) && o.title === title)) continue;
      out.push({
        key: dateKey(line, h.text),
        date: h.date,
        startTime: h.startTime ?? null,
        endTime: h.endTime ?? null,
        allDay: h.allDay,
        deadline: h.deadline,
        title,
        text: h.text,
        excerpt: excerptOf(line),
      });
      if (out.length >= max) break;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Gesamt
// ---------------------------------------------------------------------------

export function analyzeText(text: string, opts: { title?: string | null; reference: Date; fallbackTitle: string }): TextAnalysis {
  const t = text.length > ANALYZE_MAX_CHARS ? text.slice(0, ANALYZE_MAX_CHARS) : text;
  const words = wordsOf(text).length;
  return {
    summary: leadSummary(t, { title: opts.title }),
    keywords: keywordsOf(t, { title: opts.title }),
    language: detectLanguage(t),
    words,
    readingMinutes: readingMinutes(words),
    amounts: findAmounts(t),
    ibans: findIbans(t),
    dates: findDocumentDates(t, { reference: opts.reference, fallbackTitle: opts.fallbackTitle }),
  };
}
