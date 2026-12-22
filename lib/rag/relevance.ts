/**
 * Einstufung von Suchtreffern für die Suchseite (rein, ohne Modell):
 * passend, „Weniger passend“ oder verworfen.
 *
 * Hintergrund: Die Vektorsuche liefert für JEDE Anfrage die nächsten
 * Nachbarn, auch für „qwertzuiop“. Die Schwelle in der SQL-Abfrage
 * (`minSimilarity`, Standard 0,80) ließ solche Anfragen durch. Gemessen mit
 * dem echten Modell (multilingual-e5-small, q8) an 55 Abschnitten aus
 * 47 deutschen Alltagsnotizen und 8 Links (Garten, Haus, Familie, Reisen,
 * Gesundheit, Finanzen, Kochen, Arbeit, Auto), jeweils bester Abschnitt:
 *
 * - Unsinn und fremde Themen („qwertzuiop“ 0,805, „asdfghjkl“ 0,789,
 *   „lorem ipsum dolor“ 0,812, „zzzz“ 0,815, „Origami Kranich falten“ 0,822,
 *   „Präsident von Brasilien“ 0,776): 0,762–0,822.
 * - Umschreibungen ohne gemeinsames Wort, richtige Notiz vorn („Wie bekomme
 *   ich Luft aus den Heizkörpern?“ 0,864, „Was gehört in den Koffer für
 *   Ferien am Meer?“ 0,838, „Finanzamt-Papierkram“ 0,836, „Zugtickets
 *   günstig“ 0,873): 0,836–0,873.
 * - Anfragen mit gemeinsamem Wort: 0,89–0,92 (finden zusätzlich über den
 *   Volltext).
 *
 * Abstände zum Rest des Bestands (bester minus Median, bester minus
 * Mittelpunkt aller Abschnitte) trennten nicht besser als der absolute Wert
 * und hängen von der Größe des Bestands ab — deshalb feste Werte.
 */

/**
 * Darunter wird ein Treffer verworfen, der NUR über die Bedeutung kommt:
 * zwischen dem höchsten Unsinn-Wert (0,822) und der schwächsten richtigen
 * Umschreibung (0,836). Ein Treffer mit dem Suchwort im Text bleibt immer.
 */
export const MEANING_MIN = 0.83;

/**
 * Darunter steht ein reiner Bedeutungstreffer unter „Weniger passend“:
 * Hier liegen sowohl knappe richtige Umschreibungen (0,836–0,845) als auch
 * die besten Treffer für Anfragen, zu denen es nur Verwandtes gibt („Kredit
 * für Hauskauf“ → Versicherungen 0,834, „Skiurlaub buchen“ → Wandern 0,832).
 */
export const MEANING_STRONG = 0.85;

export type HitStrength = "strong" | "weak" | "none";

type Rated = { similarity: number | null; textRank: number | null };

/**
 * Untergrenze für reine Bedeutungstreffer auf der Suchseite. Setzt der
 * Betrieb SEARCH_MIN_SIMILARITY ausdrücklich, gilt dieser Wert (wer sie
 * senkt, will mehr entfernte Treffer sehen); sonst MEANING_MIN.
 */
export function meaningMin(env: Record<string, string | undefined> = process.env): number {
  const raw = env.SEARCH_MIN_SIMILARITY?.trim();
  const v = Number(raw);
  return raw && Number.isFinite(v) && v >= 0 && v < 1 ? v : MEANING_MIN;
}

/** Stuft einen Treffer ein: Volltext immer passend, sonst nach Ähnlichkeit. */
export function hitStrength(hit: Rated, min = MEANING_MIN): HitStrength {
  if (hit.textRank !== null) return "strong";
  if (hit.similarity === null || hit.similarity < min) return "none";
  return hit.similarity >= MEANING_STRONG ? "strong" : "weak";
}

/**
 * Teilt Gruppen (je Quelle) in passend und „Weniger passend“; die
 * Reihenfolge innerhalb bleibt. Eine Gruppe zählt nach ihrem stärksten
 * Treffer; verworfene Treffer müssen vorher heraus (`keepHits`).
 */
export function splitGroups<G extends { best: Rated; more: Rated[] }>(groups: readonly G[], min = MEANING_MIN): { strong: G[]; weak: G[] } {
  const strong: G[] = [];
  const weak: G[] = [];
  for (const g of groups) {
    const isStrong = [g.best, ...g.more].some((h) => hitStrength(h, min) === "strong");
    (isStrong ? strong : weak).push(g);
  }
  return { strong, weak };
}

/** Lässt verworfene Treffer weg. */
export function keepHits<T extends Rated>(hits: readonly T[], min = MEANING_MIN): T[] {
  return hits.filter((h) => hitStrength(h, min) !== "none");
}
