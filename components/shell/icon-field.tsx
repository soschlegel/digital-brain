import { PROJECT_ICON_LABEL, PROJECT_ICONS, type ProjectIcon } from "@/lib/projects/icons";

import { ProjectIconShape } from "./project-icons";

const CHOICE =
  "flex h-10 w-10 items-center justify-center rounded-lg bg-surface-2 text-ink/80 ring-offset-2 ring-offset-surface peer-checked:bg-accent-50 peer-checked:text-accent-700 peer-checked:ring-2 peer-checked:ring-ink peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-accent-500";

/**
 * Symbolwahl im Formular „Projekt bearbeiten“: echte Radio-Gruppe wie die
 * Farbwahl (Pfeiltasten, Name jedes Symbols als Label). Erste Wahl „Kein
 * Symbol“ — dann bleibt die Farbkachel mit Anfangsbuchstaben. Gesendet wird
 * nur ein Schlüssel der festen Liste.
 */
export function ProjectIconField({ idPrefix, value }: { idPrefix: string; value: ProjectIcon | null }) {
  return (
    <fieldset className="flex flex-col gap-2" data-testid="project-icon-field">
      <legend className="section-label mb-2">Symbol</legend>
      <div className="flex flex-wrap gap-1.5">
        <label className="relative flex h-11 w-11 cursor-pointer items-center justify-center" title="Kein Symbol">
          <input type="radio" name="icon" value="keins" defaultChecked={value === null} id={`${idPrefix}-icon-keins`} className="peer sr-only" />
          <span className="sr-only">Kein Symbol</span>
          <span aria-hidden="true" className={`${CHOICE} text-xs font-semibold`}>
            Aa
          </span>
        </label>
        {PROJECT_ICONS.map((icon) => (
          <label key={icon} className="relative flex h-11 w-11 cursor-pointer items-center justify-center" title={PROJECT_ICON_LABEL[icon]}>
            <input type="radio" name="icon" value={icon} defaultChecked={icon === value} id={`${idPrefix}-icon-${icon}`} className="peer sr-only" />
            <span className="sr-only">{PROJECT_ICON_LABEL[icon]}</span>
            <span aria-hidden="true" className={CHOICE}>
              <ProjectIconShape icon={icon} size={20} />
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
