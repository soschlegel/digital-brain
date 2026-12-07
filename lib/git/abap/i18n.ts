/**
 * Übersetzungen (`<name>.<typ>.i18n.<sprache>.po`) und CDS-Basisinfo
 * (`<name>.ddls.baseinfo`) aus abapGit-Repos lesen (rein).
 *
 * Beide Leser sind bewusst klein und streng begrenzt: Sie sollen eine
 * lesbare Tabelle bzw. Liste liefern oder sauber scheitern — dann zeigt die
 * Oberfläche die Datei roh. Inhalte bleiben Daten (keine Auswertung).
 */

// ---------------------------------------------------------------------------
// PO (GNU gettext)
// ---------------------------------------------------------------------------

export const PO_MAX_CHARS = 1024 * 1024;
export const PO_MAX_LINES = 50_000;
export const PO_MAX_ENTRIES = 5_000;

export type PoEntry = {
  /** `msgctxt`, sonst null. */
  context: string | null;
  /** Fundstellen aus `#:`-Kommentaren (abapGit: Text-Id, z. B. `TPOOL/I/001`). */
  references: string[];
  original: string;
  translation: string;
  /** `#, fuzzy`: Übersetzung unsicher. */
  fuzzy: boolean;
};

export type PoResult =
  | { ok: true; language: string | null; entries: PoEntry[]; truncated: boolean }
  | { ok: false; error: string };

const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", '"': '"', "\\": "\\", a: "\u0007", b: "\b", f: "\f", v: "\v" };

/** Inhalt eines PO-Strings `"…"` mit C-Escapes; null = ungültig. */
function unquote(s: string): string | null {
  const t = s.trim();
  if (t.length < 2 || !t.startsWith('"') || !t.endsWith('"')) return null;
  let out = "";
  for (let i = 1; i < t.length - 1; i++) {
    const c = t[i];
    if (c === '"') return null; // nicht maskiertes Anführungszeichen mitten im String
    if (c !== "\\") {
      out += c;
      continue;
    }
    const n = t[++i];
    if (n === undefined || i >= t.length - 1) return null;
    if (n in ESCAPES) out += ESCAPES[n];
    else if (/[0-7]/.test(n)) {
      const m = /^[0-7]{1,3}/.exec(t.slice(i, i + 3))![0];
      out += String.fromCharCode(parseInt(m, 8));
      i += m.length - 1;
    } else if (n === "x" && /^[0-9a-fA-F]{2}/.test(t.slice(i + 1, i + 3))) {
      out += String.fromCharCode(parseInt(t.slice(i + 1, i + 3), 16));
      i += 2;
    } else return null;
  }
  return out;
}

type Field = "msgctxt" | "msgid" | "msgid_plural" | "msgstr";

/**
 * Liest eine PO-Datei. Unterstützt `msgctxt`, `msgid`, `msgid_plural`,
 * `msgstr`/`msgstr[n]` (gezeigt wird die erste Form), mehrzeilige Strings,
 * Escapes, Kommentare (`#:` Fundstellen, `#,` Flags; veraltete `#~` werden
 * übersprungen). Der Kopf (`msgid ""`) liefert nur die Sprache.
 */
export function parsePo(text: string): PoResult {
  if (text.length > PO_MAX_CHARS) return { ok: false, error: "Datei ist zu groß." };
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  if (lines.length > PO_MAX_LINES) return { ok: false, error: "Datei hat zu viele Zeilen." };

  const entries: PoEntry[] = [];
  let language: string | null = null;
  let truncated = false;
  let cur: Partial<Record<Field, string>> & { refs: string[]; fuzzy: boolean } = { refs: [], fuzzy: false };
  let field: Field | "skip" | null = null;
  let seenAny = false;

  const flush = (): string | null => {
    if (cur.msgid === undefined) {
      if (cur.msgstr !== undefined || cur.msgctxt !== undefined) return "Eintrag ohne msgid.";
      cur = { refs: [], fuzzy: false };
      return null;
    }
    if (cur.msgstr === undefined) return "Eintrag ohne msgstr.";
    if (cur.msgid === "" && cur.msgctxt === undefined) {
      const m = /^Language:\s*([A-Za-z_@-]{2,20})\s*$/m.exec(cur.msgstr);
      if (m) language = m[1];
    } else if (entries.length < PO_MAX_ENTRIES) {
      entries.push({ context: cur.msgctxt ?? null, references: cur.refs, original: cur.msgid, translation: cur.msgstr, fuzzy: cur.fuzzy });
    } else truncated = true;
    cur = { refs: [], fuzzy: false };
    return null;
  };

  for (let n = 0; n < lines.length; n++) {
    const line = lines[n].trim();
    const where = ` (Zeile ${n + 1})`;
    if (!line) continue;
    if (line.startsWith("#")) {
      // Kommentar beginnt einen neuen Eintrag, wenn der vorige vollständig ist.
      if (cur.msgstr !== undefined) {
        const err = flush();
        if (err) return { ok: false, error: err + where };
      }
      field = null;
      if (line.startsWith("#~")) continue;
      // Fundstelle als Ganzes (abapGit schreibt z. B. „#: I/001, maxlen=20“).
      if (line.startsWith("#:") && line.length > 2 && cur.refs.length < 20) cur.refs.push(line.slice(2).trim().slice(0, 200));
      else if (line.startsWith("#,") && /\bfuzzy\b/.test(line)) cur.fuzzy = true;
      continue;
    }
    if (line.startsWith('"')) {
      const v = unquote(line);
      if (v === null || field === null) return { ok: false, error: `Ungültige Fortsetzungszeile${where}.` };
      if (field !== "msgid_plural" && field !== "skip") cur[field] = (cur[field] ?? "") + v;
      continue;
    }
    const m = /^(msgctxt|msgid_plural|msgid|msgstr(?:\[(\d+)\])?)\s+(".*")$/.exec(line);
    if (!m) return { ok: false, error: `Unbekannte Zeile${where}.` };
    const key = m[1].startsWith("msgstr") ? "msgstr" : (m[1] as Field);
    const v = unquote(m[3]);
    if (v === null) return { ok: false, error: `Ungültiger String${where}.` };
    // Neuer Eintrag beginnt mit msgctxt oder msgid nach einem msgstr.
    if ((key === "msgctxt" || key === "msgid") && cur.msgstr !== undefined) {
      const err = flush();
      if (err) return { ok: false, error: err + where };
    }
    if (key === "msgstr" && m[2] !== undefined && m[2] !== "0") {
      field = "skip"; // weitere Pluralformen nicht zeigen
      continue;
    }
    if (key !== "msgstr" && cur[key] !== undefined) return { ok: false, error: `${key} doppelt${where}.` };
    if (key !== "msgid_plural") cur[key] = v;
    field = key;
    seenAny = true;
  }
  const err = flush();
  if (err) return { ok: false, error: err };
  if (!seenAny) return { ok: false, error: "Keine Einträge gefunden." };
  return { ok: true, language, entries, truncated };
}

/** Sprache aus dem Dateinamen-Teil `i18n.<sprache>` (z. B. `de`, `pt-br`); sonst null. */
export function i18nLanguageOfPart(part: string | null): string | null {
  const m = /^i18n\.([a-z]{2}(?:[-_][a-z0-9]{2,4})?)$/i.exec(part ?? "");
  return m ? m[1].toUpperCase() : null;
}

// ---------------------------------------------------------------------------
// CDS-Basisinfo (JSON)
// ---------------------------------------------------------------------------

export const BASEINFO_MAX_CHARS = 512 * 1024;

export type BaseinfoList = { key: string; label: string; items: string[] };

export type BaseinfoResult =
  | { ok: true; lists: BaseinfoList[]; values: Array<[string, string]>; pretty: string }
  | { ok: false; error: string };

/**
 * Bekannte Listen der abapGit-Datei `.ddls.baseinfo` (`{"BASEINFO":{…}}`):
 * genutzte Datenquellen, Assoziationsziele, Basisobjekte,
 * Annotationsverweise, skalare Funktionen.
 */
const BASEINFO_LABELS: Record<string, string> = {
  FROM: "Datenquellen (FROM)",
  ASSOCIATED: "Assoziationsziele",
  BASE: "Basisobjekte",
  ANNO_REF: "Annotationsverweise",
  SCALAR_FUNCTION: "Skalare Funktionen",
};

/**
 * Liest die Basisinfo einer CDS-View. Listen aus Zeichenketten unter einem
 * bekannten Schlüssel werden zu Listen, einfache Werte zu Eckdaten; alles
 * andere steht nur im formatierten JSON. Ungültiges JSON → Fehler.
 */
export function parseBaseinfo(text: string): BaseinfoResult {
  if (text.length > BASEINFO_MAX_CHARS) return { ok: false, error: "Datei ist zu groß." };
  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^﻿/, ""));
  } catch {
    return { ok: false, error: "Kein gültiges JSON." };
  }
  const pretty = JSON.stringify(json, null, 2);
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  const body = isObj(json) && isObj(json.BASEINFO) ? json.BASEINFO : isObj(json) ? json : null;
  const lists: BaseinfoList[] = [];
  const values: Array<[string, string]> = [];
  if (body) {
    for (const [key, v] of Object.entries(body)) {
      if (Array.isArray(v) && v.every((x) => typeof x === "string") && BASEINFO_LABELS[key]) {
        lists.push({ key, label: BASEINFO_LABELS[key], items: (v as string[]).slice(0, 1000) });
      } else if ((typeof v === "string" && v) || typeof v === "number" || typeof v === "boolean") {
        values.push([key, String(v)]);
      }
    }
  }
  return { ok: true, lists, values: values.slice(0, 50), pretty };
}
