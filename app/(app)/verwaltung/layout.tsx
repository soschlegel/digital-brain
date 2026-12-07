import { SettingsShell } from "@/components/settings/settings-shell";
import { requireAdminPage } from "@/lib/auth/session";
import { loadSettingsEntries } from "@/lib/preferences/settings-load";

/**
 * Verwaltung (nur Admins) in vier Bereichen: Administration (Einstellungen
 * der Instanz), Benutzerverwaltung (Nutzer, ihre Rollen und Rechte),
 * KI-Endpunkte (lib/llm) und private Projekte (nur Name/Eigentümer, löschen).
 * Dieselbe gruppierte Leiste wie die persönlichen Einstellungen (Gruppe
 * „Instanz“); die Adressen bleiben. Jede Seite prüft das Admin-Recht
 * zusätzlich selbst.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireAdminPage();
  return <SettingsShell entries={await loadSettingsEntries(actor)}>{children}</SettingsShell>;
}
