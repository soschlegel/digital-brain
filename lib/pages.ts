/**
 * Seitenweises Blättern in Listen (docs/komponenten/oberflaeche.md,
 * Abschnitt „Listen blättern“) — ohne Abhängigkeiten, für Dienste, Seiten
 * und Tests. Die Seite steht als `?seite=N` in der Adresse neben den
 * übrigen Filtern; Seite 1 steht nie darin.
 */

/** Name des Parameters in der Adresse. */
export const PAGE_PARAM = "seite";

/**
 * Einträge je Seite: genug zum Überblicken, klein genug für Handy und
 * Server — und genau so viele, wie eine Sammelaktion auf einmal annimmt
 * (MOVE_MANY_MAX, ARCHIVE_MANY_MAX, INBOX_MARK_MAX), damit „Alle auf dieser
 * Seite“ nie an deren Grenze scheitert.
 */
export const LIST_PAGE_SIZE = 100;

/** Höchste Seite aus der Adresse (hält `skip` weit unter der Grenze der Datenbank); gezeigt wird höchstens die letzte vorhandene. */
export const PAGE_MAX = 100_000;

/** Seite aus der Adresse, ab 1. Kaputtes gilt als Seite 1; zu hohe Seiten kappt erst `readPage` auf die letzte. */
export function parsePage(v: string | string[] | undefined): number {
  const raw = (Array.isArray(v) ? v[0] : v) ?? "";
  if (!/^\d+$/.test(raw)) return 1;
  return Math.min(Math.max(1, Number(raw)), PAGE_MAX);
}

/** Adresse einer Liste mit dieser Seite; die übrigen Parameter bleiben. */
export function withPage(href: string, page: number): string {
  const [path, query = ""] = href.split("?", 2);
  const q = new URLSearchParams(query);
  if (page > 1) q.set(PAGE_PARAM, String(page));
  else q.delete(PAGE_PARAM);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

export type PageWindow = { skip: number; take: number };

export type ListPage<T> = {
  items: T[];
  /** Treffer über alle Seiten (nur, was der Akteur lesen darf). */
  total: number;
  /** Gezeigte Seite ab 1 — höchstens `pages`, auch wenn eine höhere verlangt war. */
  page: number;
  /** Zahl der Seiten, mindestens 1 (auch bei leerer Liste). */
  pages: number;
  /** Einträge je Seite. */
  size: number;
};

/**
 * Liest eine Seite. `read` liefert den Ausschnitt samt Gesamtzahl (beides
 * gleichzeitig, das ist der Normalfall). Liegt die verlangte Seite hinter
 * dem Ende — alte Adresse, inzwischen gelöschte Einträge —, wird einmal die
 * letzte vorhandene gelesen statt einer leeren gezeigt.
 */
export async function readPage<T>(wanted: number, size: number, read: (w: PageWindow) => Promise<{ items: T[]; total: number }>): Promise<ListPage<T>> {
  let page = Math.max(1, wanted);
  let part = await read({ skip: (page - 1) * size, take: size });
  let pages = Math.max(1, Math.ceil(part.total / size));
  if (page > pages) {
    page = pages;
    part = await read({ skip: (page - 1) * size, take: size });
    pages = Math.max(page, Math.ceil(part.total / size));
  }
  return { items: part.items, total: part.total, page, pages, size };
}

/** Nummern des ersten und letzten gezeigten Eintrags („101–200 von 650“); leere Liste: 0–0. */
export function pageRange(p: Pick<ListPage<unknown>, "items" | "page" | "size">): { from: number; to: number } {
  if (p.items.length === 0) return { from: 0, to: 0 };
  const before = (p.page - 1) * p.size;
  return { from: before + 1, to: before + p.items.length };
}
