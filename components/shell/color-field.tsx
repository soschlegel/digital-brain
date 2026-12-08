import { PROJECT_COLOR_INFO, PROJECT_COLORS, type ProjectColor } from "@/lib/projects/colors";

import { projectColorClass } from "./project-color";

/**
 * Farbwahl im Formular „Projekt bearbeiten“: echte Radio-Gruppe (Pfeiltasten
 * wechseln, der Name jeder Farbe ist das Label), Farbfelder nur als Bild.
 * Gesendet wird ausschließlich der Name aus der Palette.
 */
export function ProjectColorField({ idPrefix, value }: { idPrefix: string; value: ProjectColor }) {
  return (
    <fieldset className="flex flex-col gap-2" data-testid="project-color-field">
      <legend className="section-label mb-2">Farbe</legend>
      <div className="flex flex-wrap gap-1.5">
        {PROJECT_COLORS.map((c) => (
          <label key={c} className="relative flex h-11 w-11 cursor-pointer items-center justify-center rounded-full" title={PROJECT_COLOR_INFO[c].label}>
            <input type="radio" name="color" value={c} defaultChecked={c === value} id={`${idPrefix}-color-${c}`} className="peer sr-only" />
            <span className="sr-only">{PROJECT_COLOR_INFO[c].label}</span>
            <span
              aria-hidden="true"
              className={`h-8 w-8 rounded-full ring-offset-2 ring-offset-surface peer-checked:ring-2 peer-checked:ring-ink peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-accent-500 ${projectColorClass(c)}`}
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
