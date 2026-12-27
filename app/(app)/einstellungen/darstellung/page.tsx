import type { Metadata } from "next";

import { HelpLink } from "@/components/HelpLink";
import { ChoiceForm } from "@/components/settings/choice-form";
import { SettingSwitch } from "@/components/ui/switch";
import { requirePageActor } from "@/lib/auth/session";
import { getPreferences, getStartPrefs } from "@/lib/preferences/service";
import { START_VIEW_LABEL, START_VIEWS } from "@/lib/preferences/start-view";
import { THEME_LABEL, THEMES } from "@/lib/preferences/theme";

import { setSimilarShownAction, setStartViewAction, setThemeAction } from "../preferences-actions";

export const metadata: Metadata = { title: "Darstellung" };

const HINT = {
  system: "Folgt der Einstellung deines Geräts (hell am Tag, dunkel bei Nacht, falls eingestellt).",
  hell: "Immer helles Design.",
  dunkel: "Immer dunkles Design.",
} as const;

const START_HINT = {
  alles: "Kacheln, Heute, Wieder da, zuletzt Geändertes und offene Aufgaben.",
  ruhig: "Nur das Eingabefeld, höchstens drei Dinge für heute und ein Fundstück — ohne Zahlen, auch nicht in der Navigation.",
} as const;

/**
 * Einstellungen → Darstellung (docs/komponenten/oberflaeche.md#farbschema):
 * Farbschema, Startansicht (docs/komponenten/uebersicht.md#ruhige-startansicht)
 * und „Ähnliches anzeigen“ (docs/komponenten/aehnliches.md) — je Person.
 */
export default async function AppearancePage() {
  const actor = await requirePageActor();
  const [prefs, start] = await Promise.all([getPreferences(actor.userId), getStartPrefs(actor.userId)]);
  return (
    <div className="flex max-w-3xl flex-col gap-7">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">Darstellung</h1>
          <HelpLink to="darstellung" />
        </div>
        <p className="muted">Gilt für dich auf allen Geräten, auf denen du angemeldet bist.</p>
      </div>
      <ChoiceForm
        action={setThemeAction}
        name="theme"
        legend="Farbschema"
        value={prefs.theme}
        options={THEMES.map((t) => ({ value: t, label: THEME_LABEL[t], hint: HINT[t] }))}
        onApply="theme"
        testId="theme-form"
      />
      <div className="flex flex-col gap-2" id="startansicht">
        <ChoiceForm
          action={setStartViewAction}
          name="startView"
          legend="Startansicht"
          value={start.startView}
          options={START_VIEWS.map((v) => ({ value: v, label: START_VIEW_LABEL[v], hint: START_HINT[v] }))}
          testId="start-view-form"
        />
        <p className="flex items-center gap-2 text-[0.8125rem] text-muted">
          Die ganze Übersicht bleibt in der ruhigen Ansicht über den Link „Ganze Übersicht“ erreichbar.
          <HelpLink to="ruhigeStartansicht" compact />
        </p>
      </div>
      <section className="flex flex-col gap-2.5" id="aehnliches">
        <h2 className="section-label">Ähnliches</h2>
        <div className="rounded-xl border border-line bg-surface px-4 py-2.5 dark:border-transparent">
          <SettingSwitch
            id="schalter-aehnliches"
            label="Ähnliches anzeigen"
            hint="Unter Notizen, Links, Dateien und Grafiken sehr ähnliche Einträge zeigen, und nach dem Sichern in der Schnelleingabe den Hinweis „Ähnlich: …“."
            on={start.similarShown}
            action={setSimilarShownAction.bind(null, !start.similarShown)}
            testId="switch-aehnliches"
          />
        </div>
      </section>
    </div>
  );
}
