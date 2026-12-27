import { SettingsShell } from "@/components/settings/settings-shell";
import { FORM_WIDTH } from "@/components/ui/page-width";
import { requirePageActor } from "@/lib/auth/session";
import { loadSettingsEntries } from "@/lib/preferences/settings-load";

/** Persönliche Einstellungen: gruppierte Leiste (docs/komponenten/oberflaeche.md#einstellungen). */
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const actor = await requirePageActor();
  return (
    <SettingsShell entries={await loadSettingsEntries(actor)}>
      <div className={FORM_WIDTH}>{children}</div>
    </SettingsShell>
  );
}
