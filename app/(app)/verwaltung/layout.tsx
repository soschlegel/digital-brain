import { Tabs } from "@/components/nav-links";
import { requireAdminPage } from "@/lib/auth/session";

/**
 * Verwaltung (nur Admins) in zwei Bereichen: Administration (Einstellungen
 * der Instanz) und Benutzerverwaltung (Nutzer, ihre Rollen und Rechte).
 * Jede Seite prüft das Admin-Recht zusätzlich selbst.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdminPage();
  return (
    <div className="flex flex-col gap-6">
      <Tabs
        items={[
          { href: "/verwaltung", label: "Administration", exact: true },
          { href: "/verwaltung/benutzer", label: "Benutzerverwaltung" },
          { href: "/verwaltung/ki", label: "KI-Endpunkte" },
        ]}
      />
      {children}
    </div>
  );
}
