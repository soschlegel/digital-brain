/**
 * Adressen der Notizen-Ansicht `/notizen` (docs/komponenten/notizen.md).
 * Rein und ohne Abhängigkeiten — Server- und Client-Komponenten nutzen sie.
 *
 * Der ganze Zustand steht in der Adresse, damit Zurück/Vor, Neuladen und
 * geteilte Links funktionieren und die Seite ohne JavaScript bedienbar ist:
 *  - `ort`: Kurzname des Projekts (Notizen direkt am Projekt) bzw.
 *    `<projekt>/<topic>`; fehlt = zuletzt geänderte Notizen aller Orte,
 *  - `notiz`: Id der geöffneten Notiz,
 *  - `sort`: `titel` (sonst zuletzt geändert),
 *  - `anzahl`: wie viele Einträge die Liste zeigt („Mehr laden“).
 */

export type NoteSort = "geaendert" | "titel";

export const NOTE_PAGE_SIZE = 50;
export const NOTE_PAGE_MAX = 500;

export type NoteBrowserState = {
  /** Kurznamen des Orts; null = alle Orte (zuletzt geändert). */
  ort: { projectSlug: string; topicSlug: string | null } | null;
  notiz: string | null;
  sort: NoteSort;
  anzahl: number;
};

const SLUG = /^[a-z0-9][a-z0-9-]{0,99}$/;
const ID = /^[a-z0-9]{1,100}$/i;

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/**
 * Liest die Adresse tolerant: Unbekanntes oder Kaputtes fällt auf den
 * Standard zurück (eine falsche `ort`-Angabe bleibt erhalten, damit die
 * Seite „nicht gefunden“ melden kann statt still etwas anderes zu zeigen).
 */
export function parseNoteBrowserParams(sp: Record<string, string | string[] | undefined>): NoteBrowserState & { badOrt: boolean } {
  const rawOrt = first(sp.ort)?.trim() ?? "";
  let ort: NoteBrowserState["ort"] = null;
  let badOrt = false;
  if (rawOrt) {
    const [p, t, ...rest] = rawOrt.split("/");
    if (rest.length === 0 && SLUG.test(p) && (t === undefined || SLUG.test(t))) ort = { projectSlug: p, topicSlug: t ?? null };
    else badOrt = true;
  }
  const rawNote = first(sp.notiz)?.trim() ?? "";
  const notiz = ID.test(rawNote) ? rawNote : null;
  const sort: NoteSort = first(sp.sort) === "titel" ? "titel" : "geaendert";
  const n = Number.parseInt(first(sp.anzahl) ?? "", 10);
  const anzahl = Number.isFinite(n) && n > NOTE_PAGE_SIZE ? Math.min(Math.ceil(n / NOTE_PAGE_SIZE) * NOTE_PAGE_SIZE, NOTE_PAGE_MAX) : NOTE_PAGE_SIZE;
  return { ort, notiz, sort, anzahl, badOrt: badOrt || (rawNote !== "" && notiz === null) };
}

/** Wert des Parameters `ort`. */
export function ortValue(place: { projectSlug: string; topicSlug?: string | null }): string {
  return place.topicSlug ? `${place.projectSlug}/${place.topicSlug}` : place.projectSlug;
}

/** Adresse eines Zustands; Standardwerte bleiben weg (kurze, teilbare Links). */
export function notesBrowserHref(state: Partial<NoteBrowserState>): string {
  const q: string[] = [];
  // Schrägstrich im Wert bleibt lesbar (in der Abfrage erlaubt).
  if (state.ort) q.push(`ort=${encodeURIComponent(ortValue(state.ort)).replace(/%2F/g, "/")}`);
  if (state.notiz) q.push(`notiz=${encodeURIComponent(state.notiz)}`);
  if (state.sort === "titel") q.push("sort=titel");
  if (state.anzahl && state.anzahl > NOTE_PAGE_SIZE) q.push(`anzahl=${state.anzahl}`);
  return q.length ? `/notizen?${q.join("&")}` : "/notizen";
}
