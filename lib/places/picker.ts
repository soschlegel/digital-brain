/**
 * Reine Hilfen der Ortswahl `PlacePicker` (docs/komponenten/oberflaeche.md#ortswahl):
 * Datenform, Suche über Projekte UND Topics, sichtbare Zeilen des Baums.
 * Ohne Abhängigkeiten zu Server-Code — läuft im Browser und in Tests.
 *
 * Die Werte (`value`) rechnet der Server je Formular aus (`pipe` =
 * `projektId|topicId` wie „Verschieben“, `colon` = `projektId[:topicId]` wie
 * Schnellnotiz und Teilen-Ziel). Die Komponente schreibt sie unverändert in
 * dasselbe Formularfeld wie das frühere `<select>`.
 */
import { normalizeSearch } from "@/lib/preferences/settings-entries";
import { PUBLIC_TOPIC_MARK } from "@/lib/shares/public-topic-text";
import type { ProjectColor } from "@/lib/projects/colors";
import type { ProjectIcon } from "@/lib/projects/icons";

export type PickerTopic = {
  id: string;
  name: string;
  value: string;
  /** Schreibziele: Topic gerade öffentlich geteilt — die Ortswahl zeigt dann den Hinweis (components/shares/public-topic-notice.tsx). */
  shared?: boolean;
};

export type PickerProject = {
  id: string;
  name: string;
  color: ProjectColor;
  icon: ProjectIcon | null;
  /** Von der Person ausgeblendet: erst nach „Alle zeigen“. */
  hidden: boolean;
  /** Archiviert: als Ziel nie dabei; in Filtern wählbar und gekennzeichnet. */
  archived: boolean;
  /** Wert „direkt am Projekt“; null = dort nicht wählbar (nur Topic-Rechte bzw. kein Schreibrecht). */
  direct: string | null;
  topics: PickerTopic[];
};

/** Kanonischer Schlüssel eines Orts (unabhängig vom Format des Formularwerts). */
export function placeKey(projectId: string, topicId: string | null): string {
  return `${projectId}/${topicId ?? ""}`;
}

export type PlaceFormat = "pipe" | "colon";

/** Formularwert eines Orts im gewünschten Format. */
export function placeValue(format: PlaceFormat, projectId: string, topicId: string | null): string {
  return format === "pipe" ? `${projectId}|${topicId ?? ""}` : topicId ? `${projectId}:${topicId}` : projectId;
}

export type ResolvedPlace = { project: PickerProject; topic: PickerTopic | null; value: string; key: string };

/** Alle wählbaren Orte, Projekt für Projekt (direkt zuerst). */
export function allPlaces(projects: readonly PickerProject[]): ResolvedPlace[] {
  const out: ResolvedPlace[] = [];
  for (const p of projects) {
    if (p.direct !== null) out.push({ project: p, topic: null, value: p.direct, key: placeKey(p.id, null) });
    for (const t of p.topics) out.push({ project: p, topic: t, value: t.value, key: placeKey(p.id, t.id) });
  }
  return out;
}

/** Ort zu einem Formularwert (null = unbekannt bzw. leer). */
export function findPlace(projects: readonly PickerProject[], value: string): ResolvedPlace | null {
  if (!value) return null;
  return allPlaces(projects).find((x) => x.value === value) ?? null;
}

/** Beschriftung in einer nativen Auswahlliste (nur ohne JavaScript zu sehen): geteilte Topics gekennzeichnet. */
export function markPublic(label: string, shared: boolean | undefined): string {
  return shared ? `${label} ${PUBLIC_TOPIC_MARK}` : label;
}

/** Ziele einer eigenen Rückfall-Liste (`fallback` der Ortswahl) mit derselben Kennzeichnung. */
export function markPublicTargets(targets: ReadonlyArray<{ value: string; label: string }>, projects: readonly PickerProject[]): Array<{ value: string; label: string }> {
  const shared = new Set(projects.flatMap((p) => p.topics.filter((t) => t.shared).map((t) => t.value)));
  return targets.map((t) => ({ value: t.value, label: markPublic(t.label, shared.has(t.value)) }));
}

/** „Projekt › Topic“ bzw. „Projekt“ — so steht der Ort auf dem Knopf. */
export function placeLabel(p: ResolvedPlace): string {
  return p.topic ? `${p.project.name} › ${p.topic.name}` : p.project.name;
}

function words(query: string): string[] {
  return normalizeSearch(query).split(" ").filter(Boolean);
}

const hits = (hay: string, ws: string[]) => {
  const h = normalizeSearch(hay);
  return ws.every((w) => h.includes(w));
};

/**
 * Suche: Ein Projekt trifft mit seinem Namen (dann alle seine Orte), ein
 * Topic mit eigenem Namen oder „Projekt Topic“ („garten beete“ findet Beete
 * im Garten). Liefert je Projekt die passenden Orte; Projekte mit Treffer
 * am Wortanfang zuerst, ausgeblendete/archivierte nachrangig.
 */
export function searchPlaces(projects: readonly PickerProject[], query: string): Array<{ project: PickerProject; direct: boolean; topics: PickerTopic[] }> {
  const ws = words(query);
  if (ws.length === 0) return [];
  const out: Array<{ project: PickerProject; direct: boolean; topics: PickerTopic[]; rank: number }> = [];
  for (const p of projects) {
    const projectHit = hits(p.name, ws);
    const topics = projectHit ? p.topics : p.topics.filter((t) => hits(t.name, ws) || hits(`${p.name} ${t.name}`, ws));
    const direct = projectHit && p.direct !== null;
    if (!direct && topics.length === 0) continue;
    const starts = normalizeSearch(p.name).startsWith(ws[0]) || topics.some((t) => normalizeSearch(t.name).startsWith(ws[0]));
    out.push({ project: p, direct, topics, rank: (p.hidden || p.archived ? 2 : 0) + (starts ? 0 : 1) });
  }
  return out.sort((a, b) => a.rank - b.rank).map(({ project, direct, topics }) => ({ project, direct, topics }));
}

/**
 * Teile eines Namens für die Hervorhebung: Treffer der Suchwörter
 * (Groß-/Kleinschreibung egal). Nur Text — nie HTML aus Namen.
 */
export function highlight(name: string, query: string): Array<{ text: string; hit: boolean }> {
  const ws = query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  if (ws.length === 0) return [{ text: name, hit: false }];
  const lower = name.toLowerCase();
  const marks = new Array<boolean>(name.length).fill(false);
  for (const w of ws) {
    let i = lower.indexOf(w);
    while (i >= 0) {
      for (let k = i; k < i + w.length; k++) marks[k] = true;
      i = lower.indexOf(w, i + w.length);
    }
  }
  const parts: Array<{ text: string; hit: boolean }> = [];
  for (let i = 0; i < name.length; i++) {
    const last = parts[parts.length - 1];
    if (last && last.hit === marks[i]) last.text += name[i];
    else parts.push({ text: name[i], hit: marks[i] });
  }
  return parts;
}

/** Eine Zeile der Auswahl (Baum bzw. Ebene am Handy). */
export type PickerRow =
  | { kind: "heading"; id: string; label: string }
  | { kind: "project"; id: string; project: PickerProject; expanded: boolean }
  | { kind: "place"; id: string; place: ResolvedPlace; level: 1 | 2; withProject: boolean }
  | { kind: "empty"; id: string; label: string; value: string }
  | { kind: "toggle"; id: string; label: string }
  | { kind: "back"; id: string; label: string }
  | { kind: "more"; id: string; label: string };

/** Höchstens so viele Zeilen auf einmal — darüber „Suche verfeinern“ (bleibt bei Hunderten Orten flüssig). */
export const ROW_LIMIT = 500;

export type RowState = {
  query: string;
  /** Aufgeklappte Projekte (Desktop-Baum). */
  expanded: ReadonlySet<string>;
  /** „Alle zeigen“: ausgeblendete Projekte mit aufführen. */
  showHidden: boolean;
  /** Handy: gewähltes Projekt der zweiten Ebene (null = Projektliste). */
  level: string | null;
  narrow: boolean;
};

/**
 * Sichtbare Zeilen: ohne Suche „Zuletzt benutzt“ und der Baum (am Handy
 * Ebenen), mit Suche die Treffer gruppiert nach Projekt. Projekte ohne Topics
 * mit direktem Ort sind selbst wählbar (kein Aufklappen nötig).
 */
export function pickerRows(
  projects: readonly PickerProject[],
  opts: { recent: readonly string[]; empty: { label: string; value: string } | null },
  s: RowState,
): PickerRow[] {
  const rows: PickerRow[] = [];
  const place = (p: PickerProject, t: PickerTopic | null): ResolvedPlace => ({
    project: p,
    topic: t,
    value: t ? t.value : (p.direct ?? ""),
    key: placeKey(p.id, t?.id ?? null),
  });
  const leafProject = (p: PickerProject) => p.topics.length === 0 && p.direct !== null;
  const hiddenCount = projects.filter((p) => p.hidden).length;
  const pool = projects.filter((p) => s.showHidden || !p.hidden);

  if (s.query.trim()) {
    const found = searchPlaces(pool, s.query);
    if (found.length === 0) return [{ kind: "heading", id: "keine", label: "Kein Ort gefunden" }];
    for (const f of found) {
      if (rows.length >= ROW_LIMIT) {
        rows.push({ kind: "more", id: "mehr", label: "Weitere Treffer — Suche verfeinern" });
        break;
      }
      if (s.narrow || leafProject(f.project)) {
        if (f.direct) rows.push({ kind: "place", id: `o-${f.project.id}-`, place: place(f.project, null), level: 1, withProject: false });
        for (const t of f.topics) rows.push({ kind: "place", id: `o-${f.project.id}-${t.id}`, place: place(f.project, t), level: 1, withProject: true });
      } else {
        rows.push({ kind: "project", id: `p-${f.project.id}`, project: f.project, expanded: true });
        if (f.direct) rows.push({ kind: "place", id: `o-${f.project.id}-`, place: place(f.project, null), level: 2, withProject: false });
        for (const t of f.topics) rows.push({ kind: "place", id: `o-${f.project.id}-${t.id}`, place: place(f.project, t), level: 2, withProject: false });
      }
    }
    if (!s.showHidden && hiddenCount > 0) rows.push({ kind: "toggle", id: "alle", label: `Auch ausgeblendete durchsuchen (${hiddenCount})` });
    return rows;
  }

  // Handy, zweite Ebene: die Orte eines Projekts.
  if (s.narrow && s.level) {
    const p = projects.find((x) => x.id === s.level);
    if (p) {
      rows.push({ kind: "back", id: "zurueck", label: "Alle Projekte" });
      if (p.direct !== null) rows.push({ kind: "place", id: `o-${p.id}-`, place: place(p, null), level: 1, withProject: false });
      for (const t of p.topics) rows.push({ kind: "place", id: `o-${p.id}-${t.id}`, place: place(p, t), level: 1, withProject: false });
      return rows;
    }
  }

  if (opts.empty) rows.push({ kind: "empty", id: "leer", label: opts.empty.label, value: opts.empty.value });

  const all = new Map(allPlaces(projects).map((x) => [x.key, x] as const));
  const recent = opts.recent.map((k) => all.get(k)).filter((x): x is ResolvedPlace => x !== undefined && (s.showHidden || !x.project.hidden));
  if (recent.length > 0) {
    rows.push({ kind: "heading", id: "h-zuletzt", label: "Zuletzt benutzt" });
    for (const r of recent.slice(0, 5)) rows.push({ kind: "place", id: `z-${r.key}`, place: r, level: 1, withProject: true });
    rows.push({ kind: "heading", id: "h-alle", label: "Alle Orte" });
  }

  for (const p of pool) {
    if (rows.length >= ROW_LIMIT) {
      rows.push({ kind: "more", id: "mehr", label: "Weitere Projekte — Suchfeld benutzen" });
      break;
    }
    if (leafProject(p)) {
      rows.push({ kind: "place", id: `o-${p.id}-`, place: place(p, null), level: 1, withProject: false });
      continue;
    }
    const expanded = !s.narrow && s.expanded.has(p.id);
    rows.push({ kind: "project", id: `p-${p.id}`, project: p, expanded });
    if (!expanded) continue;
    if (p.direct !== null) rows.push({ kind: "place", id: `o-${p.id}-`, place: place(p, null), level: 2, withProject: false });
    for (const t of p.topics) rows.push({ kind: "place", id: `o-${p.id}-${t.id}`, place: place(p, t), level: 2, withProject: false });
  }
  if (hiddenCount > 0) rows.push({ kind: "toggle", id: "alle", label: s.showHidden ? "Ausgeblendete verbergen" : `Alle zeigen (${hiddenCount} ausgeblendet)` });
  return rows;
}

/** Zeilen, auf denen die Tastatur stehen kann (keine Überschriften). */
export function isFocusable(r: PickerRow): boolean {
  return r.kind !== "heading";
}
