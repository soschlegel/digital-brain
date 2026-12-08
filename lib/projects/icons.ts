/**
 * Symbole je Projekt (docs/komponenten/oberflaeche.md#projektsymbole): eine
 * feste Auswahl, gespeichert wird nur der Schlüssel. Die Formen stehen in
 * components/shell/project-icons.tsx; hier nur Schlüssel, Namen und die
 * Prüfung der Eingabe — nie freies SVG oder eine Adresse.
 */
import { z } from "zod";

export const PROJECT_ICONS = [
  "haus",
  "garten",
  "arbeit",
  "code",
  "buch",
  "schule",
  "herz",
  "gesundheit",
  "familie",
  "tier",
  "kueche",
  "werkzeug",
  "auto",
  "fahrrad",
  "reise",
  "welt",
  "geld",
  "kamera",
  "musik",
  "sport",
  "spiel",
  "idee",
  "stern",
  "termine",
] as const;

export type ProjectIcon = (typeof PROJECT_ICONS)[number];

/** Zugänglicher Name je Symbol (Radio-Gruppe, `title`). */
export const PROJECT_ICON_LABEL: Record<ProjectIcon, string> = {
  haus: "Haus",
  garten: "Garten",
  arbeit: "Arbeit",
  code: "Code",
  buch: "Buch",
  schule: "Schule",
  herz: "Herz",
  gesundheit: "Gesundheit",
  familie: "Familie",
  tier: "Haustier",
  kueche: "Küche",
  werkzeug: "Werkzeug",
  auto: "Auto",
  fahrrad: "Fahrrad",
  reise: "Reise",
  welt: "Welt",
  geld: "Geld",
  kamera: "Kamera",
  musik: "Musik",
  sport: "Sport",
  spiel: "Spiele",
  idee: "Idee",
  stern: "Stern",
  termine: "Termine",
};

const ICON_SET = new Set<string>(PROJECT_ICONS);

/** Gespeicherter Wert → Symbol; Unbekanntes (alte Daten, Handarbeit in der DB) → keins. */
export function projectIconOf(p: { icon?: string | null }): ProjectIcon | null {
  return p.icon && ICON_SET.has(p.icon) ? (p.icon as ProjectIcon) : null;
}

/** Eingabe aus Formularen: leer oder „keins“ = kein Symbol (null), sonst ein Schlüssel der Liste. */
export const projectIconField = z
  .string()
  .trim()
  .transform((v) => (v === "" || v === "keins" ? null : v))
  .pipe(z.enum(PROJECT_ICONS).nullable());
