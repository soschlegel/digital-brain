/**
 * Syntaxhervorhebung für die Live-Vorschau des Notiz-Editors: Der Browser
 * lädt kein shiki (Bündelgröße), sondern fragt gesammelt die kleine Route
 * POST /api/notizen/hervorheben (dieselbe serverseitige Hervorhebung wie in
 * der gerenderten Notiz). Ergebnisse werden zwischengespeichert; Fehler
 * lassen den Block einfach ohne Farben.
 */
import type { CodeLine } from "@/components/git/highlight";

export const CLIENT_HIGHLIGHT_MAX_CHARS = 50_000;
const BATCH_MAX = 30;
const CACHE_MAX = 300;

type Waiter = { key: string; code: string; lang: string; resolve: (lines: CodeLine[] | null) => void };

const cache = new Map<string, CodeLine[] | null>();
const inflight = new Map<string, Promise<CodeLine[] | null>>();
let queue: Waiter[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

function remember(key: string, lines: CodeLine[] | null) {
  cache.set(key, lines);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
}

async function flush() {
  timer = null;
  const batch = queue.slice(0, BATCH_MAX);
  queue = queue.slice(BATCH_MAX);
  if (queue.length) timer = setTimeout(() => void flush(), 0);
  try {
    const res = await fetch("/api/notizen/hervorheben", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ blocks: batch.map((w) => ({ code: w.code, lang: w.lang })) }),
    });
    const data = (await res.json().catch(() => ({}))) as { blocks?: Array<{ lines: CodeLine[]; highlighted: boolean }> };
    batch.forEach((w, i) => {
      const r = res.ok ? data.blocks?.[i] : undefined;
      const lines = r?.highlighted ? r.lines : null;
      if (res.ok) remember(w.key, lines);
      inflight.delete(w.key);
      w.resolve(lines);
    });
  } catch {
    for (const w of batch) {
      inflight.delete(w.key);
      w.resolve(null);
    }
  }
}

/** Tokens je Zeile oder null (unbekannte Sprache, zu groß, Fehler). */
export function requestHighlight(code: string, lang: string | null): Promise<CodeLine[] | null> {
  if (!lang || code.length > CLIENT_HIGHLIGHT_MAX_CHARS) return Promise.resolve(null);
  const key = `${lang}\u0000${code}`;
  if (cache.has(key)) return Promise.resolve(cache.get(key)!);
  const running = inflight.get(key);
  if (running) return running;
  const p = new Promise<CodeLine[] | null>((resolve) => queue.push({ key, code, lang, resolve }));
  inflight.set(key, p);
  timer ??= setTimeout(() => void flush(), 50);
  return p;
}

/** Schon bekanntes Ergebnis (ohne Anfrage) — für sofortige Anzeige. */
export function cachedHighlight(code: string, lang: string | null): CodeLine[] | null | undefined {
  if (!lang) return null;
  return cache.get(`${lang}\u0000${code}`);
}
