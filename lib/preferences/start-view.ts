/**
 * Startansicht je Person (docs/komponenten/uebersicht.md#ruhige-startansicht).
 * Rein und ohne Abhängigkeiten außer zod — Layout, Startseite,
 * Einstellungsseite und Tests nutzen dieselben Werte.
 *
 * „alles“ ist der Standard: Wer nichts einstellt, sieht die Übersicht wie
 * bisher. „ruhig“ zeigt auf „/“ nur das Eingabefeld, höchstens drei fällige
 * Dinge und ein Fundstück, und blendet die Zähler der Navigation aus.
 */
import { z } from "zod";

export const START_VIEWS = ["alles", "ruhig"] as const;
export type StartView = (typeof START_VIEWS)[number];

export const START_VIEW_LABEL: Record<StartView, string> = { alles: "Übersicht (alles)", ruhig: "Ruhig" };

export const startViewField = z.enum(START_VIEWS, "Unbekannte Startansicht.");

/** Gespeicherten Wert tolerant lesen: Unbekanntes = Standard. */
export function startViewOf(value: string | null | undefined): StartView {
  return value === "ruhig" ? "ruhig" : "alles";
}

/**
 * Adresse der vollen Übersicht, auch in der ruhigen Einstellung (Link „Ganze
 * Übersicht“, Lesezeichen). Ein Parameter statt eigener Route: `/` bleibt
 * die eine Startseite, und Verknüpfungen wie `/?schnellnotiz=1` gelten für
 * beide Ansichten.
 */
export const FULL_OVERVIEW_HREF = "/?ansicht=alles";

/** Welche Ansicht `/` zeigt: die ruhige nur mit Einstellung „ruhig“ und ohne `?ansicht=alles`. */
export function showCalm(startView: StartView, ansicht: string | string[] | undefined): boolean {
  return startView === "ruhig" && ansicht !== "alles";
}
