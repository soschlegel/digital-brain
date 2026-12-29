/**
 * Farbschema je Person (docs/komponenten/oberflaeche.md#farbschema). Rein und
 * ohne Abhängigkeiten außer zod — das Wurzel-Layout liest das Cookie, die
 * Einstellungsseite und der Dienst prüfen damit.
 *
 * Gespeichert wird die Wahl in der Datenbank (`UserPreference.theme`, gilt
 * auf allen Geräten) und zusätzlich im Cookie `db_design`: Das
 * Wurzel-Layout setzt daraus schon im ersten HTML `data-theme` an `<html>`,
 * ohne Sitzung nachzuschlagen — kein Flackern beim Laden. Stimmt das Cookie
 * nicht mit der Datenbank überein (anderes Gerät, andere Person im selben
 * Browser), gleicht `ThemeSync` es nach dem Laden an.
 */
import { z } from "zod";

export const THEMES = ["system", "hell", "dunkel"] as const;
export type Theme = (typeof THEMES)[number];

export const THEME_LABEL: Record<Theme, string> = { system: "Wie das System", hell: "Hell", dunkel: "Dunkel" };

export const themeField = z.enum(THEMES, "Unbekanntes Farbschema.");

/** Cookie mit der Wahl — nicht `HttpOnly`, weil `ThemeSync` es im Browser angleicht. */
export const THEME_COOKIE = "db_design";

/** Wert des Cookies → Schema; alles Unbekannte = System. */
export function themeOf(value: string | undefined | null): Theme {
  return value === "hell" || value === "dunkel" ? value : "system";
}

/** Attribut `data-theme` an `<html>`: nur bei fester Wahl, sonst entscheidet `prefers-color-scheme`. */
export function themeAttribute(theme: Theme): "hell" | "dunkel" | undefined {
  return theme === "system" ? undefined : theme;
}

export const PROJECT_ORDERS = ["alphabetisch", "zuletzt"] as const;
export type ProjectOrder = (typeof PROJECT_ORDERS)[number];
export const PROJECT_ORDER_LABEL: Record<ProjectOrder, string> = { alphabetisch: "Alphabetisch", zuletzt: "Zuletzt benutzt zuerst" };
export const projectOrderField = z.enum(PROJECT_ORDERS, "Unbekannte Reihenfolge.");
