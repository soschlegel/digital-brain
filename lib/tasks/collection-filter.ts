/**
 * Filter der Sammelseite „Aufgaben“ (/aufgaben) — rein, für Seite und Tests.
 *
 * Alle Filter stehen in der Adresse, damit eine Ansicht teilbar ist und der
 * Zurück-Knopf des Browsers wie erwartet arbeitet. Gelesen wird tolerant:
 * Unbekanntes oder Kaputtes fällt still auf den Standard zurück (eine alte,
 * geteilte Adresse soll nie eine Fehlerseite zeigen). Standardwerte stehen
 * nie in der Adresse, so bleibt sie kurz.
 */
import { z } from "zod";

import { SLUG_MAX, SLUG_PATTERN } from "@/lib/slug";

export const TASK_STATUS = ["open", "done", "all"] as const;
export const TASK_DUE = ["all", "overdue", "today", "week", "none"] as const;
export const TASK_GROUPING = ["due", "project"] as const;

export type TaskCollectionFilter = {
  /** Kurzname des Projekts oder null = alle. */
  project: string | null;
  /** Kurzname des Topics (nur mit Projekt); null = Projekt samt sichtbaren Topics. */
  topic: string | null;
  status: (typeof TASK_STATUS)[number];
  mine: boolean;
  due: (typeof TASK_DUE)[number];
  group: (typeof TASK_GROUPING)[number];
  /** Auch ausgeblendete und archivierte Projekte (ohne gewähltes Projekt). */
  quiet: boolean;
  /** Auch Kästchen aus Notizen, die als Checkliste geführt werden. */
  checklists: boolean;
  /** Seite ab 1. */
  page: number;
};

export const DEFAULT_TASK_FILTER: TaskCollectionFilter = {
  project: null,
  topic: null,
  status: "open",
  mine: false,
  due: "all",
  group: "due",
  quiet: false,
  checklists: false,
  page: 1,
};

/** Werte in der Adresse (deutsch, wie die übrigen Adressen der App). */
const STATUS_PARAM = { open: "offen", done: "erledigt", all: "alle" } as const;
const DUE_PARAM = { all: "", overdue: "ueberfaellig", today: "heute", week: "woche", none: "ohne" } as const;

/** Höchste Seite, die die Adresse annimmt (mehr als genug für einige tausend Aufgaben). */
export const TASK_PAGE_MAX = 1000;

const slug = z.string().min(1).max(SLUG_MAX).regex(SLUG_PATTERN);

type Params = Record<string, string | string[] | undefined> | URLSearchParams;

function one(params: Params, key: string): string | undefined {
  const v = params instanceof URLSearchParams ? (params.get(key) ?? undefined) : params[key];
  return Array.isArray(v) ? v[0] : v;
}

function reverse<T extends string>(map: Record<T, string>, value: string | undefined): T | undefined {
  if (value === undefined) return undefined;
  return (Object.keys(map) as T[]).find((k) => map[k] === value && value !== "");
}

/** Liest die Filter aus den Suchparametern der Seite (Next.js) oder einer URLSearchParams. */
export function parseTaskFilter(params: Params): TaskCollectionFilter {
  const project = slug.safeParse(one(params, "projekt"));
  const topic = slug.safeParse(one(params, "topic"));
  const page = z.coerce.number().int().min(1).max(TASK_PAGE_MAX).safeParse(one(params, "seite"));
  return {
    project: project.success ? project.data : null,
    // Ein Topic ohne Projekt ist nicht eindeutig (Kurznamen gelten je Projekt).
    topic: project.success && topic.success ? topic.data : null,
    status: reverse(STATUS_PARAM, one(params, "status")) ?? "open",
    mine: one(params, "wer") === "meine",
    due: reverse(DUE_PARAM, one(params, "faellig")) ?? "all",
    group: one(params, "gruppe") === "projekt" ? "project" : "due",
    quiet: one(params, "alle-projekte") === "1",
    checklists: one(params, "checklisten") === "1",
    page: page.success ? page.data : 1,
  };
}

/** Suchparameter einer Ansicht; Standardwerte bleiben weg. */
export function taskFilterQuery(f: TaskCollectionFilter): string {
  const q = new URLSearchParams();
  if (f.project) q.set("projekt", f.project);
  if (f.project && f.topic) q.set("topic", f.topic);
  if (f.status !== "open") q.set("status", STATUS_PARAM[f.status]);
  if (f.mine) q.set("wer", "meine");
  if (f.due !== "all") q.set("faellig", DUE_PARAM[f.due]);
  if (f.group !== "due") q.set("gruppe", "projekt");
  if (f.quiet && !f.project) q.set("alle-projekte", "1");
  if (f.checklists) q.set("checklisten", "1");
  if (f.page > 1) q.set("seite", String(f.page));
  return q.toString();
}

export const TASKS_PATH = "/aufgaben";

/**
 * Adresse nach einer Änderung. Jede Änderung eines Filters führt zurück auf
 * Seite 1 (sonst landet man nach dem Eingrenzen auf einer leeren Seite 7);
 * nur ein ausdrücklicher Seitenwechsel behält die übrigen Filter.
 */
export function taskFilterHref(f: TaskCollectionFilter, change: Partial<TaskCollectionFilter> = {}): string {
  const next: TaskCollectionFilter = { ...f, ...change };
  if (!("page" in change)) next.page = 1;
  // Anderes Projekt → das Topic gehört nicht mehr dazu.
  if ("project" in change && change.project !== f.project && !("topic" in change)) next.topic = null;
  const q = taskFilterQuery(next);
  return q ? `${TASKS_PATH}?${q}` : TASKS_PATH;
}

/** Ist irgendein Filter gesetzt, der die Menge einschränkt? (Leerzustand: „Filter zurücksetzen“.) */
export function hasNarrowingFilter(f: TaskCollectionFilter): boolean {
  return f.project !== null || f.mine || f.due !== "all" || f.status === "done";
}

/**
 * Zahl der vom Standard abweichenden Filter — Anzeige am eingeklappten Knopf
 * „Filter“ (Handy). Projekt und Topic zählen je einzeln; die Gruppierung ist
 * kein Filter (sie blendet nichts aus), „alle Projekte einbeziehen“ und
 * „Checklisten einblenden“ auch nicht (sie erweitern nur).
 */
export function activeFilterCount(f: TaskCollectionFilter): number {
  return [f.project !== null, f.project !== null && f.topic !== null, f.status !== "open", f.mine, f.due !== "all"].filter(Boolean).length;
}

export const TASK_STATUS_LABEL: Record<TaskCollectionFilter["status"], string> = { open: "Offen", done: "Erledigt", all: "Alle" };
export const TASK_DUE_LABEL: Record<TaskCollectionFilter["due"], string> = {
  all: "Jede Fälligkeit",
  overdue: "Überfällig",
  today: "Heute",
  week: "Nächste 7 Tage",
  none: "Ohne Datum",
};
