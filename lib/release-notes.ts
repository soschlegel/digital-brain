/**
 * Neuigkeiten („Was ist neu?“) aus `CHANGELOG.md` — reine Funktionen ohne
 * Dateizugriff (die Datei liest lib/release-notes-data.ts).
 *
 * Format je Release, neueste zuerst:
 *
 *     ## 2026-11-28.13 — Kurztitel ([#31](https://github.com/…/pull/31))
 *
 *     - Stichpunkt in Anwendersprache
 *       (Folgezeilen eingerückt)
 *
 *     Für den Betrieb (Update eines laufenden Stacks):
 *
 *     - Hinweis für den Betreiber
 *
 * Die Kennung ist das Datum des Merges nach `main` plus laufende Nummer am
 * Tag. Der Verweis auf den Pull Request am Ende der Überschrift ist
 * optional. Alles vor der ersten `## `-Überschrift (Titel, Einleitung)
 * wird übergangen. Absätze ohne Aufzählungszeichen vor den Stichpunkten
 * gelten als Einleitung des Release.
 *
 * Betreiberhinweise: Alles unter einer Zeile „Für den Betrieb …:“ sowie
 * einzelne Stichpunkte, die mit „Für den Betrieb:“ beginnen, sind für den
 * Betreiber (Admins) gedacht und stehen getrennt in `ops`.
 */

export type Release = {
  /** Kennung „JJJJ-MM-TT.N“. */
  id: string;
  /** Datum „JJJJ-MM-TT“. */
  date: string;
  /** Laufende Nummer am Tag (ab 1). */
  seq: number;
  title: string;
  /** Nummer des Pull Requests, falls in der Überschrift verlinkt. */
  pr: number | null;
  /** Einleitende Sätze ohne Aufzählung. */
  intro: string[];
  /** Stichpunkte für alle Anwender. */
  items: string[];
  /** Stichpunkte nur für den Betreiber (Admins). */
  ops: string[];
};

export type ParseResult = { releases: Release[]; errors: string[] };

const ID_RE = /^(\d{4})-(\d{2})-(\d{2})\.([1-9]\d{0,2})$/;
const HEADING_RE = /^##\s+(\S+)\s+—\s+(.+?)\s*$/;
const PR_RE = /\s*\(\[#(\d+)\]\(https:\/\/github\.com\/[^)\s]+\)\)\s*$/;
/** Zeile, ab der alles bis zum nächsten Release Betreiberhinweis ist. */
export const OPS_RE = /^Für den Betrieb\b[^:]*:\s*$/;
const OPS_ITEM_RE = /^Für den Betrieb:\s*(.+)$/;

/** Zerlegt eine Kennung; null bei falschem Format oder unmöglichem Datum. */
export function parseReleaseId(id: string): { date: string; seq: number } | null {
  const m = ID_RE.exec(id);
  if (!m) return null;
  const [, y, mo, d, n] = m;
  const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  if (date.getUTCFullYear() !== Number(y) || date.getUTCMonth() !== Number(mo) - 1 || date.getUTCDate() !== Number(d)) return null;
  return { date: `${y}-${mo}-${d}`, seq: Number(n) };
}

/** Vergleicht zwei gültige Kennungen: kleiner als 0, wenn a älter ist als b. */
export function compareReleaseIds(a: string, b: string): number {
  const pa = parseReleaseId(a);
  const pb = parseReleaseId(b);
  if (!pa || !pb) throw new Error(`Ungültige Release-Kennung: ${!pa ? a : b}`);
  if (pa.date !== pb.date) return pa.date < pb.date ? -1 : 1;
  return pa.seq - pb.seq;
}

type Draft = Release & { line: number; valid: boolean; lastBucket: "items" | "ops" | null; section: "main" | "ops" };

/**
 * Liest den Text von `CHANGELOG.md`. Fehlerhafte Stellen landen mit
 * Zeilennummer in `errors` (der Test der echten Datei verlangt eine leere
 * Liste); die App zeigt dann nur die einwandfreien Releases.
 */
export function parseReleaseNotes(text: string): ParseResult {
  const errors: string[] = [];
  const releases: Release[] = [];
  // HTML-Kommentare entfernen, Zeilenzahl dabei erhalten.
  const lines = text.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, "")).split(/\r?\n/);

  let cur: Draft | null = null;

  const finish = () => {
    if (!cur) return;
    if (cur.items.length === 0 && cur.ops.length === 0) errors.push(`Zeile ${cur.line}: Release ${cur.id} ohne Stichpunkte`);
    else if (cur.valid) {
      const { line: _l, valid: _v, lastBucket: _b, section: _s, ...release } = cur;
      releases.push(release);
    }
    cur = null;
  };

  lines.forEach((raw, i) => {
    const lineNo = i + 1;
    const line = raw.replace(/\s+$/, "");
    if (line.startsWith("## ")) {
      finish();
      const m = HEADING_RE.exec(line);
      const parsed = m ? parseReleaseId(m[1]) : null;
      if (!m || !parsed) {
        errors.push(`Zeile ${lineNo}: Überschrift nicht im Format „## JJJJ-MM-TT.N — Titel“`);
        cur = { id: m?.[1] ?? "?", date: "", seq: 0, title: "", pr: null, intro: [], items: [], ops: [], line: lineNo, valid: false, lastBucket: null, section: "main" };
      } else {
        const pr = PR_RE.exec(m[2]);
        cur = {
          id: m[1],
          ...parsed,
          title: pr ? m[2].replace(PR_RE, "") : m[2],
          pr: pr ? Number(pr[1]) : null,
          intro: [],
          items: [],
          ops: [],
          line: lineNo,
          valid: true,
          lastBucket: null,
          section: "main",
        };
      }
      return;
    }
    if (!cur) return; // Einleitung vor dem ersten Release
    if (line.trim() === "") {
      cur.lastBucket = null;
      return;
    }
    if (OPS_RE.test(line)) {
      cur.section = "ops";
      cur.lastBucket = null;
      return;
    }
    const item = /^[-*]\s+(.*)$/.exec(line);
    if (item) {
      const body = item[1].trim();
      const opsItem = OPS_ITEM_RE.exec(body);
      const bucket: "items" | "ops" = cur.section === "ops" || opsItem ? "ops" : "items";
      cur[bucket].push(opsItem ? opsItem[1].trim() : body);
      cur.lastBucket = bucket;
      return;
    }
    if (/^\s+\S/.test(line) && cur.lastBucket) {
      const list = cur[cur.lastBucket];
      list[list.length - 1] = `${list[list.length - 1]} ${line.trim()}`;
      return;
    }
    // Absatz ohne Aufzählung: nur vor dem ersten Stichpunkt als Einleitung zulässig.
    if (cur.items.length === 0 && cur.ops.length === 0 && cur.section === "main") {
      cur.intro.push(line.trim());
      return;
    }
    errors.push(`Zeile ${lineNo}: nur Stichpunkte („- …“) nach der ersten Aufzählung erlaubt`);
  });
  finish();

  // Eindeutig und absteigend sortiert (neueste zuerst).
  const seen = new Set<string>();
  const unique: Release[] = [];
  for (const r of releases) {
    if (seen.has(r.id)) {
      errors.push(`Release ${r.id} doppelt`);
      continue;
    }
    seen.add(r.id);
    const prev = unique[unique.length - 1];
    if (prev && compareReleaseIds(r.id, prev.id) > 0) errors.push(`Release ${r.id} steht unter dem älteren ${prev.id} — neueste zuerst`);
    unique.push(r);
  }
  unique.sort((a, b) => compareReleaseIds(b.id, a.id));
  return { releases: unique, errors };
}

/** Höchstens so viele Releases zeigt der Hinweis „Was ist neu?“. */
export const WHATS_NEW_LIMIT = 3;

/**
 * Welche Releases ein Nutzer im Hinweis sieht.
 *
 * - Noch nichts gesehen (kein Cookie) oder eine unlesbare Kennung: nur das
 *   neueste.
 * - Sonst alle neueren als das zuletzt gesehene, höchstens `limit`; die
 *   übrigen zählt `more`.
 * - Nichts Neues: leere Liste, kein Hinweis.
 */
export function releasesSince(releases: Release[], lastSeenId: string | null | undefined, limit = WHATS_NEW_LIMIT): { show: Release[]; more: number } {
  if (releases.length === 0) return { show: [], more: 0 };
  if (!lastSeenId || !parseReleaseId(lastSeenId)) return { show: releases.slice(0, 1), more: 0 };
  const newer = releases.filter((r) => compareReleaseIds(r.id, lastSeenId) > 0);
  const show = newer.slice(0, Math.max(1, limit));
  return { show, more: newer.length - show.length };
}

/** „28. November 2026“ — Datum einer Kennung für die Anzeige. */
export function formatReleaseDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** Name des Cookies, in dem der Browser das zuletzt gesehene Release dieses Nutzers merkt. */
export function seenCookieName(userId: string): string {
  return `db_neu_${userId.replace(/[^A-Za-z0-9]/g, "")}`;
}
