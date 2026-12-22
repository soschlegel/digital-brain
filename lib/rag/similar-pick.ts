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

/** Standard und Obergrenze der Anzahl. */
export const SIMILAR_DEFAULT_LIMIT = 3;
export const SIMILAR_MAX_LIMIT = 10;

export type NeighborRow = { sourceType: string; sourceId: string; similarity: number };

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
    if (!Number.isFinite(sim) || sim < min) continue;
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
