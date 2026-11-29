/**
 * Strukturierte Ausgabe der Zusammenfassung robust lesen. Lokale Modelle
 * halten sich nicht immer an „nur JSON“: Code-Zäune, Vorrede, englische
 * Schlüssel, Stichworte als Text mit Kommas. Gelesen wird tolerant — was
 * danach nicht plausibel ist, wird VERWORFEN statt gespeichert (lieber keine
 * Kurzfassung als Unsinn). Rein, getestet in tests/llm/summary-parse.test.ts.
 */
export type ParsedSummary = { summary: string; keywords: string[] };

export const SUMMARY_MIN_CHARS = 20;
export const SUMMARY_MAX_CHARS = 1200;
export const KEYWORDS_MAX = 8;
export const KEYWORD_MAX_CHARS = 40;

/** Erstes vollständiges JSON-Objekt im Text (Klammern gezählt, Zeichenketten beachtet). */
export function firstJsonObject(text: string): string | null {
  for (let start = text.indexOf("{"); start >= 0; start = text.indexOf("{", start + 1)) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (c === "\\") escaped = true;
        else if (c === '"') inString = false;
        continue;
      }
      if (c === '"') inString = true;
      else if (c === "{") depth++;
      else if (c === "}") {
        depth--;
        if (depth === 0) {
          const candidate = text.slice(start, i + 1);
          try {
            JSON.parse(candidate);
            return candidate;
          } catch {
            break;
          }
        }
      }
    }
  }
  return null;
}

function cleanText(s: string): string {
  return s
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function pick(obj: Record<string, unknown>, names: string[]): unknown {
  for (const [k, v] of Object.entries(obj)) if (names.includes(k.toLowerCase())) return v;
  return undefined;
}

/** Liefert Kurzfassung und Stichworte oder null (unbrauchbar → verwerfen). */
export function parseSummaryOutput(raw: string): ParsedSummary | null {
  // Denkblöcke mancher lokaler Modelle (<think>…</think>) vorher entfernen.
  const text = raw.replace(/<think>[\s\S]*?<\/think>/gi, "");
  const json = firstJsonObject(text);
  if (!json) return null;
  const obj = JSON.parse(json) as unknown;
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const o = obj as Record<string, unknown>;
  const s = pick(o, ["kurzfassung", "zusammenfassung", "summary"]);
  const k = pick(o, ["stichworte", "schlagworte", "schlagwörter", "keywords", "tags"]);
  if (typeof s !== "string") return null;
  const summary = cleanText(s);
  if (summary.length < SUMMARY_MIN_CHARS || summary.length > SUMMARY_MAX_CHARS) return null;
  // Typische Zeichen, dass statt einer Kurzfassung etwas anderes kam (Anweisungen, Markierungen, HTML).
  if (/<<<|>>>|<\/?[a-z][^>]*>/i.test(summary)) return null;
  const list = Array.isArray(k) ? k : typeof k === "string" ? k.split(/[,;\n]/) : [];
  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const kw = cleanText(item).replace(/^[#\-*•\s]+/, "").replace(/[.;,]+$/, "");
    if (!kw || kw.length > KEYWORD_MAX_CHARS || /<|>/.test(kw)) continue;
    const key = kw.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    keywords.push(kw);
    if (keywords.length >= KEYWORDS_MAX) break;
  }
  if (keywords.length === 0) return null;
  return { summary, keywords };
}
