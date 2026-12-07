import { SettingsShell } from "@/components/settings/settings-shell";
import { requirePageActor } from "@/lib/auth/session";
import { loadSettingsEntries } from "@/lib/preferences/settings-load";

/** Persönliche Einstellungen: gruppierte Leiste (docs/komponenten/oberflaeche.md#einstellungen). */
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const actor = await requirePageActor();
  return <SettingsShell entries={await loadSettingsEntries(actor)}>{children}</SettingsShell>;
}
