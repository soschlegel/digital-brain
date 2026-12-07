import type { Metadata } from "next";

import { HelpLink } from "@/components/HelpLink";
import { ChoiceForm } from "@/components/settings/choice-form";
import { requirePageActor } from "@/lib/auth/session";
import { getPreferences } from "@/lib/preferences/service";
import { THEME_LABEL, THEMES } from "@/lib/preferences/theme";

import { setThemeAction } from "../preferences-actions";

export const metadata: Metadata = { title: "Darstellung" };

const HINT = {
  system: "Folgt der Einstellung deines Geräts (hell am Tag, dunkel bei Nacht, falls eingestellt).",
  hell: "Immer helles Design.",
  dunkel: "Immer dunkles Design.",
} as const;

/** Einstellungen → Darstellung: Farbschema je Person (docs/komponenten/oberflaeche.md#farbschema). */
export default async function AppearancePage() {
  const actor = await requirePageActor();
  const prefs = await getPreferences(actor.userId);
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
    </div>
  );
}
