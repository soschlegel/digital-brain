/**
 * Filter des Reiters „Aufgaben“ (Projekt und Topic) in der Adresse — rein.
 * Wie auf der Sammelseite (collection-filter.ts) tolerant gelesen, und
 * Standardwerte fehlen in der Adresse. `erledigt=1` (auch Erledigte) gab es
 * schon vor dem Umschalter und bleibt; `erledigt=nur` kam mit ihm dazu.
 */
import { PAGE_PARAM, parsePage } from "@/lib/pages";

import type { TaskCollectionFilter } from "./collection-filter";

export type PlaceTaskFilter = Pick<TaskCollectionFilter, "status" | "mine" | "checklists" | "page">;

export type PlaceTaskParams = { wer?: string | string[]; erledigt?: string | string[]; checklisten?: string | string[]; seite?: string | string[] };

export function parsePlaceTaskFilter(sp: PlaceTaskParams): PlaceTaskFilter {
  return {
    status: sp.erledigt === "1" ? "all" : sp.erledigt === "nur" ? "done" : "open",
    mine: sp.wer === "meine",
    checklists: sp.checklisten === "1",
    page: parsePage(sp.seite),
  };
}

/** Adresse nach einer Änderung; wie auf der Sammelseite führt jede außer dem Seitenwechsel auf Seite 1. */
export function placeTaskHref(base: string, current: PlaceTaskFilter, change: Partial<PlaceTaskFilter> = {}): string {
  const f = { ...current, page: 1, ...change };
  const q = new URLSearchParams();
  if (f.mine) q.set("wer", "meine");
  if (f.status !== "open") q.set("erledigt", f.status === "all" ? "1" : "nur");
  if (f.checklists) q.set("checklisten", "1");
  if (f.page > 1) q.set(PAGE_PARAM, String(f.page));
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}
