/**
 * Reine Hilfen rund um die Zugriffe eines API-Keys: Beschriftungen, Bündeln
 * für die Liste, Filter und Zusammenfassung der Auswahl. Bewusst ohne
 * "use client": Liste (Server) und Auswahl (scope-picker.tsx, Client) nutzen
 * dieselben Werte — aus einer Client-Datei bekäme der Server nur Verweise.
 */
import type { ApiKeyView } from "@/lib/auth/api-keys";
import { normalizeSearch } from "@/lib/preferences/settings-entries";

export type Access = "READ" | "WRITE";

export const ACCESS_LABEL: Record<Access, string> = { READ: "Lesen", WRITE: "Schreiben" };

export type ScopeTarget = {
  projectId: string;
  projectName: string;
  /** Darf der Nutzer Inhalte am Projekt selbst lesen? */
  projectReadable: boolean;
  topics: Array<{ id: string; name: string }>;
};

/** Ein Scope, dessen Ziel der Nutzer nicht mehr lesen darf — nur zur Anzeige, wird beim Speichern entfernt. */
export type LostScope = { label: string; access: Access };

/** Auswahl im Formular: `p:<projektId>` bzw. `t:<topicId>` → Zugriff; leer oder fehlend = kein Zugriff. */
export type ScopeValues = Readonly<Record<string, Access | "" | undefined>>;

type ScopeView = Pick<ApiKeyView["scopes"][number], "access" | "project" | "topic" | "available">;

/** „Garten“ bzw. „Garten / Beete“. */
export function scopeName(s: Pick<ScopeView, "project" | "topic">): string {
  if (s.project) return s.project.name;
  if (s.topic) return `${s.topic.project.name} / ${s.topic.name}`;
  return "?";
}

/** Zugriffe eines Keys für die Liste gebündelt; Ziele ohne Zugriff stehen nur unter `lost`, denn dort wirkt der Key nicht. */
export function groupScopes(scopes: readonly ScopeView[]): { write: string[]; read: string[]; lost: string[] } {
  const names = (access: Access) =>
    scopes
      .filter((s) => s.available && s.access === access)
      .map(scopeName)
      .sort((a, b) => a.localeCompare(b, "de"));
  return {
    write: names("WRITE"),
    read: names("READ"),
    lost: scopes.filter((s) => !s.available).map((s) => `${scopeName(s)} (${ACCESS_LABEL[s.access]})`),
  };
}

export type TargetMatch = {
  visible: boolean;
  /** Ein Topic selbst passt (nicht nur sein Projekt) — dann klappt das Projekt auf. */
  topicHit: boolean;
  /** Sichtbare Topics; passt das Projekt, sind es alle. */
  topicIds: ReadonlySet<string>;
};

/**
 * Filter der Auswahl: Alle Wörter müssen vorkommen, im Projektnamen allein
 * oder in Projekt und Topic zusammen („garten beete“). Leere Suche zeigt alles.
 */
export function matchTarget(target: ScopeTarget, query: string): TargetMatch {
  const words = normalizeSearch(query).split(" ").filter(Boolean);
  const all = new Set(target.topics.map((t) => t.id));
  if (words.length === 0) return { visible: true, topicHit: false, topicIds: all };
  const project = normalizeSearch(target.projectName);
  const projectHit = words.every((w) => project.includes(w));
  const hits = target.topics.filter((t) => {
    const topic = normalizeSearch(t.name);
    return words.some((w) => topic.includes(w)) && words.every((w) => topic.includes(w) || project.includes(w));
  });
  return { visible: projectHit || hits.length > 0, topicHit: hits.length > 0, topicIds: projectHit ? all : new Set(hits.map((t) => t.id)) };
}

/** „2 ausgewählt: Garten (Schreiben), Garten / Beete (Lesen)“ — über alle Ziele, auch weggefilterte. */
export function selectionSummary(targets: readonly ScopeTarget[], values: ScopeValues): string {
  const parts: string[] = [];
  const add = (key: string, name: string) => {
    const access = values[key];
    if (access) parts.push(`${name} (${ACCESS_LABEL[access]})`);
  };
  for (const t of targets) {
    if (t.projectReadable) add(`p:${t.projectId}`, t.projectName);
    for (const topic of t.topics) add(`t:${topic.id}`, `${t.projectName} / ${topic.name}`);
  }
  return parts.length === 0 ? "Noch nichts ausgewählt." : `${parts.length} ausgewählt: ${parts.join(", ")}`;
}
