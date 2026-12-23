/**
 * Auswahl für „Ähnliches“ (rein, ohne Datenbank und Modell): aus den
 * Nachbar-Abschnitten einer Quelle die ähnlichsten anderen Quellen.
 * Beschreibung und Messwerte: docs/komponenten/aehnliches.md.
 */

/**
 * Mindest-Ähnlichkeit (Kosinus, bestes Abschnitt-Paar) zwischen zwei
 * Quellen. Gemessen mit dem echten Modell (multilingual-e5-small, q8) an
 * 51 deutschen Alltagsnotizen in zehn Bereichen (1275 Paare,
 * docs/komponenten/aehnliches.md):
 *
 * - fast doppelt (derselbe Gedanke anders formuliert): 0,902–0,961
 * - gleiches Thema, andere Seite („Heizung entlüften“ ↔ „Heizungswartung“):
 *   0,832–0,853
 * - gleicher Bereich (Kochen, Auto …): 0,773–0,891
 * - fremde Bereiche: 0,723–0,877 („Ferienbetreuung“ ↔ „Urlaubsantrag“
 *   0,877, „Fenster abdichten“ ↔ „Winterreifen“ 0,874)
 *
 * Unterhalb der Doppelten überlappen alle Gruppen — „gleiches Thema“ ist
 * vom Fremden nicht zu trennen. Quelle-zu-Quelle-Werte liegen höher als
 * Anfrage-zu-Text (relevance.ts), weil beide Seiten „passage:“-Texte mit
 * ähnlichem Aufbau sind. Lieber nichts zeigen als Unsinn: zwischen dem
 * höchsten Nicht-Doppelten (0,891) und dem niedrigsten Doppelten (0,902).
 */
export const SIMILAR_MIN = 0.895;

/**
 * Kurze Abschnitte brauchen eine strengere Grenze: Einzeiler wie „Das ist
 * ein Test Eintrag“ und „Audio von Sören“ kamen im Index (Titel + Inhalt als
 * „passage:“-Text) auf 0,895, obwohl sie nichts verbindet — bei wenigen
 * Wörtern prägt der gemeinsame Aufbau den Vektor stärker als der Inhalt.
 * Gemessen an 14 Einzeilern (91 Paare, Titel = Inhalt wie bei Schnellnotizen):
 *
 * - derselbe Gedanke („Kürbissuppe ausprobieren“ ↔ „Kürbissuppe kochen“
 *   0,962, „Zahnarzt anrufen“ ↔ „Zahnarzt Termin machen“ 0,949, „Test
 *   Eintrag“ ↔ „Testeintrag“ 0,942)
 * - verwandt („Reifen wechseln“ ↔ „Winterreifen aufziehen lassen“ 0,923)
 * - fremd: bis 0,911 (21 von 91 Paaren lagen über 0,895)
 *
 * Deshalb gilt, sobald einer der beiden Abschnitte kürzer als
 * `SHORT_CHARS` ist, `SIMILAR_MIN_SHORT` (zwischen 0,923 und 0,942).
 * `SHORT_CHARS` meint wirklich Einzeiler: Notizen aus zwei, drei Sätzen
 * (um 150–250 Zeichen) sind die Grundlage von `SIMILAR_MIN`; mit der
 * strengeren Grenze fände sich dort derselbe Gedanke in anderen Worten
 * (0,902–0,961) oft nicht mehr.
 */
export const SIMILAR_MIN_SHORT = 0.935;
export const SHORT_CHARS = 80;

/** Standard und Obergrenze der Anzahl. */
export const SIMILAR_DEFAULT_LIMIT = 3;
export const SIMILAR_MAX_LIMIT = 10;

/** `minChars`: Länge des kürzeren der beiden verglichenen Abschnitte (fehlt sie, gilt die normale Grenze). */
export type NeighborRow = { sourceType: string; sourceId: string; similarity: number; minChars?: number };

export type SimilarCandidate = { sourceType: string; sourceId: string; similarity: number };

const keyOf = (r: { sourceType: string; sourceId: string }) => `${r.sourceType}:${r.sourceId}`;

/**
 * Je Zielquelle der beste Wert, ohne die Quelle selbst und ohne
 * ausgeschlossene (schon verknüpfte) Quellen, nur ab `min`. Sortiert:
 * zuerst laufende Arbeit, dann archivierte bzw. ausgeblendete Orte
 * (`quiet`), innerhalb nach Ähnlichkeit; höchstens `limit`.
 */
export function pickSimilar(
  rows: readonly NeighborRow[],
  opts: { self: { sourceType: string; sourceId: string }; exclude?: ReadonlySet<string>; min?: number; limit?: number; quiet?: (c: SimilarCandidate) => boolean },
): SimilarCandidate[] {
  const min = opts.min ?? SIMILAR_MIN;
  const limit = opts.limit ?? SIMILAR_DEFAULT_LIMIT;
  const selfKey = keyOf(opts.self);
  const best = new Map<string, SimilarCandidate>();
  for (const r of rows) {
    const k = keyOf(r);
    if (k === selfKey || opts.exclude?.has(k)) continue;
    const sim = Number(r.similarity);
    const needed = r.minChars !== undefined && r.minChars < SHORT_CHARS ? Math.max(min, SIMILAR_MIN_SHORT) : min;
    if (!Number.isFinite(sim) || sim < needed) continue;
    const prev = best.get(k);
    if (!prev || sim > prev.similarity) best.set(k, { sourceType: r.sourceType, sourceId: r.sourceId, similarity: sim });
  }
  const quiet = opts.quiet ?? (() => false);
  return [...best.values()]
    .sort((a, b) => Number(quiet(a)) - Number(quiet(b)) || b.similarity - a.similarity || keyOf(a).localeCompare(keyOf(b)))
    .slice(0, limit);
}

/** Schlüssel für `exclude` (Art + Kennung). */
export function similarKey(sourceType: string, sourceId: string): string {
  return `${sourceType}:${sourceId}`;
}
