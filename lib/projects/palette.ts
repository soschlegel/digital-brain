/**
 * Farben für Projekte (docs/komponenten/oberflaeche.md). Rein und ganz ohne
 * Importe — auch die Tailwind-Konfiguration liest diese Datei (CSS-Variablen
 * je Farbschema), dazu die Dienste und die Tests (Kontrast). Die Prüfung
 * von Formulareingaben steht in ./colors.ts.
 *
 * Gespeichert wird nur der Name aus dieser festen Liste, nie ein CSS-Wert
 * aus einer Eingabe. Ohne gespeicherte Farbe gilt eine aus der Projekt-Id
 * abgeleitete, damit bestehende Projekte sofort unterscheidbar sind.
 */
/**
 * Reihenfolge mit Absicht: Benachbarte Farben liegen weit auseinander (Ton
 * UND Helligkeit), denn neue Projekte bekommen sie reihum — so sehen die
 * ersten Projekte einer Instanz sofort verschieden aus. Ähnliche Töne
 * (Orange/Rot, Violett/Indigo) sind klar getrennt; geprüft wird der
 * Farbabstand in tests/misc/project-colors.test.ts.
 */
export const PROJECT_COLORS = ["gruen", "blau", "orange", "violett", "tuerkis", "pink", "gelb", "rot", "indigo", "graublau"] as const;
export type ProjectColor = (typeof PROJECT_COLORS)[number];

/**
 * Je Farbe ein Ton für das helle und das dunkle Design. Die hellen Töne sind
 * dunkler gewählt, damit die Kachel auf hellem Grund noch mindestens 3:1
 * erreicht; der Buchstabe auf der Kachel (schmale Leiste) nimmt Schwarz oder
 * Weiß, je nachdem, was mehr Kontrast hat. Geprüft in tests/misc/project-colors.test.ts.
 */
export const PROJECT_COLOR_INFO: Record<ProjectColor, { label: string; light: string; dark: string }> = {
  gruen: { label: "Grün", light: "#2f8a55", dark: "#3fa66b" },
  blau: { label: "Blau", light: "#3570b5", dark: "#4a90d9" },
  orange: { label: "Orange", light: "#b05e0a", dark: "#e8973a" },
  violett: { label: "Violett", light: "#8a3fbf", dark: "#b071e8" },
  tuerkis: { label: "Türkis", light: "#1f8591", dark: "#2fb8c9" },
  pink: { label: "Pink", light: "#b03d7c", dark: "#d6589b" },
  gelb: { label: "Gelb", light: "#8c6d0c", dark: "#d9b53c" },
  rot: { label: "Rot", light: "#b02a2a", dark: "#c93c3c" },
  indigo: { label: "Indigo", light: "#3d48b8", dark: "#5c66dc" },
  graublau: { label: "Graublau", light: "#5d6f88", dark: "#7f93ad" },
};

/**
 * Farbe für ein neues Projekt: die in der Instanz am seltensten genutzte,
 * bei Gleichstand die frühere in Palettenreihenfolge (`counts`: Name →
 * Zahl der Projekte, fehlende = 0).
 */
export function leastUsedColor(counts: ReadonlyMap<string, number>): ProjectColor {
  let best: ProjectColor = PROJECT_COLORS[0];
  for (const c of PROJECT_COLORS) if ((counts.get(c) ?? 0) < (counts.get(best) ?? 0)) best = c;
  return best;
}

export function isProjectColor(v: unknown): v is ProjectColor {
  return typeof v === "string" && (PROJECT_COLORS as readonly string[]).includes(v);
}

/**
 * Rückfall, falls ein Projekt (noch) keine gespeicherte Farbe hat: aus der
 * Id abgeleitet, stabil. Neue Projekte bekommen beim Anlegen eine Farbe
 * (`leastUsedColor`), bestehende hat die Migration reihum versorgt.
 */
export function defaultProjectColor(id: string): ProjectColor {
  // FNV-1a über die Zeichen — kurz, ohne Kryptografie, gut genug zum Streuen.
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return PROJECT_COLORS[h % PROJECT_COLORS.length];
}

/** Wirksame Farbe eines Projekts: gespeicherte, falls gültig, sonst die abgeleitete. */
export function projectColorOf(p: { id: string; color?: string | null }): ProjectColor {
  return isProjectColor(p.color) ? p.color : defaultProjectColor(p.id);
}

// ---------------------------------------------------------------------------
// Kontrast (WCAG 2.x) — für die Wahl der Schriftfarbe und die Tests.
// ---------------------------------------------------------------------------

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) throw new Error(`Keine Farbe: ${hex}`);
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(channel);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Schwarz oder Weiß — was auf dieser Farbe besser lesbar ist. */
export function textOn(hex: string): "#000000" | "#ffffff" {
  return contrastRatio(hex, "#000000") >= contrastRatio(hex, "#ffffff") ? "#000000" : "#ffffff";
}

/** "#3fa66b" → "63 166 107" (Schreibweise der CSS-Variablen, siehe app/globals.css). */
export function rgbTriplet(hex: string): string {
  return hexToRgb(hex).join(" ");
}
