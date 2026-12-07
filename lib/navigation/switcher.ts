/**
 * Reine Hilfen des Schnellwechslers (docs/komponenten/rag-suche.md#schnellwechsler):
 * Treffer aus der schon geladenen Navigation (Projekte, Topics, Seiten der
 * App) und „Zuletzt besucht“. Ohne Abhängigkeiten — Client und Tests.
 */
import { normalizeSearch } from "@/lib/preferences/settings-entries";

export type SwitcherPage = {
  label: string;
  href: string;
  /** Gruppe in der Trefferliste: Bereiche der App, Einstellungen, Verwaltung. */
  group: "Bereiche" | "Einstellungen" | "Verwaltung";
  keywords: string[];
};

type TopicLike = { id: string; slug: string; name: string; lastVisit: number | null };
type ProjectLike = { id: string; slug: string; name: string; lastVisit: number | null; topics: TopicLike[] };

export type PlaceHit<P extends ProjectLike> = { project: P; topic: TopicLike | null; at: number };

/** Höchstens so viele Treffer je Gruppe (Projekte, Topics, Seiten). */
export const LOCAL_LIMIT = 6;

const matches = (hay: string, words: string[]) => {
  const h = normalizeSearch(hay);
  return words.every((w) => h.includes(w));
};

/** Wortanfang vor Wortmitte: „gar“ findet „Garten“ vor „Biergarten“. */
const startsRank = (name: string, words: string[]) => (normalizeSearch(name).startsWith(words[0] ?? "") ? 0 : 1);

export function matchProjects<P extends ProjectLike>(projects: P[], query: string): P[] {
  const words = normalizeSearch(query).split(" ").filter(Boolean);
  if (words.length === 0) return [];
  return projects
    .filter((p) => matches(p.name, words))
    .sort((a, b) => startsRank(a.name, words) - startsRank(b.name, words))
    .slice(0, LOCAL_LIMIT);
}

/** Topics nach eigenem Namen oder „Projekt Topic“ (so findet „garten beete“ das Topic Beete im Garten). */
export function matchTopics<P extends ProjectLike>(projects: P[], query: string): Array<{ project: P; topic: TopicLike }> {
  const words = normalizeSearch(query).split(" ").filter(Boolean);
  if (words.length === 0) return [];
  const out: Array<{ project: P; topic: TopicLike; rank: number }> = [];
  for (const p of projects) {
    for (const t of p.topics) {
      if (matches(t.name, words)) out.push({ project: p, topic: t, rank: startsRank(t.name, words) });
      else if (matches(`${p.name} ${t.name}`, words)) out.push({ project: p, topic: t, rank: 2 });
    }
  }
  return out
    .sort((a, b) => a.rank - b.rank)
    .slice(0, LOCAL_LIMIT)
    .map(({ project, topic }) => ({ project, topic }));
}

export function matchPages(pages: SwitcherPage[], query: string): SwitcherPage[] {
  const words = normalizeSearch(query).split(" ").filter(Boolean);
  if (words.length === 0) return [];
  return pages
    .filter((p) => matches([p.label, ...p.keywords].join(" "), words))
    .sort((a, b) => startsRank(a.label, words) - startsRank(b.label, words))
    .slice(0, LOCAL_LIMIT);
}

/** Zuletzt besuchte Orte (Projekt selbst oder Topic), jüngster zuerst. */
export function recentPlaces<P extends ProjectLike>(projects: P[], limit = LOCAL_LIMIT): Array<PlaceHit<P>> {
  const all: Array<PlaceHit<P>> = [];
  for (const p of projects) {
    if (p.lastVisit) all.push({ project: p, topic: null, at: p.lastVisit });
    for (const t of p.topics) if (t.lastVisit) all.push({ project: p, topic: t, at: t.lastVisit });
  }
  return all.sort((a, b) => b.at - a.at).slice(0, limit);
}

/**
 * Ausgeblendete und archivierte Projekte nachrangig (stabil, sonst gleiche
 * Reihenfolge): Sie bleiben erreichbar, drängen sich aber nicht vor.
 */
export function demoteQuiet<T>(list: T[], quiet: (item: T) => boolean): T[] {
  return [...list.filter((x) => !quiet(x)), ...list.filter(quiet)];
}

/** Kennzeichen hinter dem Ort: „archiviert“ vor „ausgeblendet“. */
export function quietLabel(p: { archived?: boolean; hidden?: boolean }): string | null {
  return p.archived ? "archiviert" : p.hidden ? "ausgeblendet" : null;
}

/** `%`, `_` und `\` sind in LIKE besonders — für die Titelsuche als Text behandeln. */
export function likeEscape(q: string): string {
  return q.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Adresse der Volltextsuche für die letzte Zeile. */
export function fullTextHref(query: string): string {
  return `/suche?q=${encodeURIComponent(query.trim())}`;
}
