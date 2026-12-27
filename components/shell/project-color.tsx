import type { ProjectColor } from "@/lib/projects/colors";
import type { ProjectIcon } from "@/lib/projects/icons";

import { ProjectIconShape } from "./project-icons";

/**
 * Klassen je Projektfarbe — ausgeschrieben, damit Tailwind sie findet (keine
 * zusammengesetzten Klassennamen). Werte: tailwind.config.ts aus
 * lib/projects/colors.ts. Die Farbe ist nie das einzige Merkmal: Daneben
 * steht immer der Name.
 */
const TILE: Record<ProjectColor, string> = {
  gruen: "bg-pc-gruen text-pc-gruen-fg",
  blau: "bg-pc-blau text-pc-blau-fg",
  orange: "bg-pc-orange text-pc-orange-fg",
  pink: "bg-pc-pink text-pc-pink-fg",
  violett: "bg-pc-violett text-pc-violett-fg",
  tuerkis: "bg-pc-tuerkis text-pc-tuerkis-fg",
  gelb: "bg-pc-gelb text-pc-gelb-fg",
  rot: "bg-pc-rot text-pc-rot-fg",
  indigo: "bg-pc-indigo text-pc-indigo-fg",
  graublau: "bg-pc-graublau text-pc-graublau-fg",
};

export function projectColorClass(color: ProjectColor): string {
  return TILE[color];
}

const SIZE = {
  /** Punkt in Unterzeilen (Ort eines Inhalts). */
  dot: "h-2 w-2 rounded-[3px]",
  /** Seitenleiste ausgeklappt. */
  sm: "h-5 w-5 rounded-md text-[0.6875rem] font-semibold leading-none",
  /** Schmale Leiste, Ortswahl, Schnellwechsler. */
  md: "h-8 w-8 rounded-lg text-sm font-semibold",
  /** Projektkopf, Projektliste. */
  lg: "h-9 w-9 rounded-[10px] text-sm font-semibold",
} as const;

/** Größe des Symbols je Kachelgröße (im Punkt keins — zu klein zum Erkennen). */
const ICON_SIZE = { dot: 0, sm: 13, md: 18, lg: 20 } as const;

/**
 * Farbkachel eines Projekts. Rein schmückend (`aria-hidden`) — der Name
 * steht daneben bzw. am Link. Mit Symbol (lib/projects/icons.ts) steht es
 * auf der Kachel, sonst immer der Anfangsbuchstabe — nur der Punkt
 * (`size="dot"`) bleibt leer, er ist zu klein; Kontrast ≥ 4,5:1 (tests/misc/project-colors.test.ts).
 */
export function ProjectTile({
  color,
  icon = null,
  name,
  size = "sm",
  className = "",
}: {
  color: ProjectColor;
  icon?: ProjectIcon | null;
  className?: string;
  // Der Name ist Pflicht, sobald die Kachel groß genug für den Buchstaben ist.
} & ({ size: "dot"; name?: undefined } | { size?: Exclude<keyof typeof SIZE, "dot">; name: string })) {
  const showIcon = icon && size !== "dot";
  const initial = !showIcon && name ? (name.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toUpperCase() : null;
  return (
    <span
      aria-hidden="true"
      data-color={color}
      data-icon={showIcon ? icon : undefined}
      // Der Buchstabe kommt per CSS: So steht er nicht im Text der Zeile (Kopieren, Suche im Browser).
      data-letter={initial ?? undefined}
      data-testid="project-color"
      className={`inline-flex shrink-0 items-center justify-center ${SIZE[size]} ${TILE[color]} ${initial ? "before:content-[attr(data-letter)]" : ""} ${className}`}
    >
      {showIcon && <ProjectIconShape icon={icon} size={ICON_SIZE[size]} />}
    </span>
  );
}
