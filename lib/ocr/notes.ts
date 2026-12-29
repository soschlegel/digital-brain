/**
 * Hinweise am Ergebnis von Texterkennung (./run.ts) und Bildmodell
 * (lib/llm/vision.ts), damit beide dasselbe gleich sagen. Rein, ohne Datenbank.
 */

/** Eine Seite, die sich nicht lesen ließ; `reason` ohne Seitenzahl. */
export type PageFailure = { page: number; reason: string };

/** So viele betroffene Seiten nennt der Hinweis. */
const PAGES_NAMED = 3;

function sentence(s: string): string {
  return `${s.trim().replace(/\.$/, "")}.`;
}

/** Unlesbare Seiten: Anzahl und die ersten davon; der Grund nur, wenn er für alle derselbe ist. */
export function unreadableNote(failures: readonly PageFailure[]): string | null {
  if (failures.length === 0) return null;
  const same = failures.every((f) => f.reason === failures[0].reason);
  const why = same ? `: ${failures[0].reason}` : "";
  if (failures.length === 1) return sentence(`Seite ${failures[0].page} ließ sich nicht lesen${why}`);
  const named = failures.slice(0, PAGES_NAMED).map((f) => f.page).join(", ");
  return sentence(`${failures.length} Seiten ließen sich nicht lesen (Seiten ${named}${failures.length > PAGES_NAMED ? " und weitere" : ""})${why}`);
}

/** Grund, wenn tesseract an einer Seite das Zeitlimit reißt (`runTool`, lib/transcription/tools.ts). */
const PAGE_TIMEOUT = "Zeitlimit überschritten";

/**
 * Liest aus einem gespeicherten Hinweis der Texterkennung, ob keine Seite
 * lesbar war — nur für Ergebnisse von vor Issue #182: Dort zählte `pagesDone`
 * auch Seiten, an denen tesseract scheiterte. Im Zweifel false. Die Wortlaute
 * sind die von `unreadableNote` und die der Fassung vor Issue #173
 * („Seite 1: Grund“, nannte nur eine Seite).
 */
export function noteSaysNothingRead(message: string, r: { pagesDone: number; pageCount: number }): boolean {
  const failed = /^Seite \d+(?::| ließ sich nicht )/.test(message) ? 1 : Number(/^(\d+) Seiten ließen sich nicht lesen/.exec(message)?.[1] ?? 0);
  if (failed === 0) return false;
  if (failed === r.pageCount) return true;
  // Vor dem Ende abgebrochen (Zeitlimit je Datei) oder PDF kürzer als angenommen: Seiten mit diesem Grund stecken alle in `pagesDone`.
  return failed === r.pagesDone && new RegExp(`^[^:]* nicht lesen[^:]*: ${PAGE_TIMEOUT}\\.`).test(message);
}

/** Text einer Seite war länger als erlaubt und ist gekürzt (nur Bildmodell). `pages` = betroffene Seiten; Bilder haben keine Seitenzahl. */
export function shortenedNote(pages: readonly number[], maxChars: number, isPdf: boolean): string | null {
  if (pages.length === 0) return null;
  const max = maxChars.toLocaleString("de-DE");
  if (!isPdf) return `Sehr viel Text: Nur die ersten ${max} Zeichen sind übernommen.`;
  if (pages.length === 1) return `Sehr viel Text auf Seite ${pages[0]}: Nur die ersten ${max} Zeichen sind übernommen.`;
  const named = pages.slice(0, PAGES_NAMED).join(", ");
  return `Sehr viel Text auf ${pages.length} Seiten (Seiten ${named}${pages.length > PAGES_NAMED ? " und weitere" : ""}): Je Seite sind nur die ersten ${max} Zeichen übernommen.`;
}

/** Das Bildmodell hörte an seinem Ausgabelimit auf (nur Bildmodell); wie viel fehlt, weiß niemand. */
export function cutOffNote(pages: readonly number[], isPdf: boolean): string | null {
  if (pages.length === 0) return null;
  const rest = "hat die KI vorzeitig aufgehört; der Text ist vermutlich unvollständig.";
  if (!isPdf) return "Die KI hat vorzeitig aufgehört; der Text ist vermutlich unvollständig.";
  if (pages.length === 1) return `Auf Seite ${pages[0]} ${rest}`;
  const named = pages.slice(0, PAGES_NAMED).join(", ");
  return `Auf ${pages.length} Seiten (Seiten ${named}${pages.length > PAGES_NAMED ? " und weitere" : ""}) ${rest}`;
}

/** Grund für eine Seite, zu der vor dem Ausgabelimit gar kein Text kam (etwa ein Modell, das erst lange nachdenkt). */
export const CUT_OFF_EMPTY = "Die KI hat aufgehört, bevor Text kam";

/**
 * Seitengrenze: `total` = alle Seiten, die zu lesen wären; null = unbekannt
 * (`more`: dahinter kann noch etwas kommen). `withoutText`: gezählt sind nur
 * die Seiten ohne Textebene.
 */
export function limitNote(o: { read: number; total: number | null; more?: boolean; withoutText: boolean; ai?: boolean }): string | null {
  const verb = o.ai ? "mit KI gelesen" : "wurden gelesen";
  if (o.total === null) return o.more ? `Nur die ersten ${o.read} Seiten ${o.ai ? "wurden mit KI gelesen" : verb}.` : null;
  return o.total > o.read ? `Nur ${o.read} von ${o.total} Seiten ${o.withoutText ? "ohne Text " : ""}${verb}.` : null;
}

/** Mehrere Hinweise hintereinander; keiner verdeckt den anderen. */
export function joinNotes(...notes: Array<string | null | undefined>): string | null {
  return notes.filter(Boolean).join(" ") || null;
}
