import { Tabs } from "@/components/nav-links";
import { googleCalendarAvailability } from "@/lib/calendar/google/config";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  // „Kalender“ erst, wenn Google eingerichtet und in der Verwaltung eingeschaltet ist.
  const calendar = (await googleCalendarAvailability()).available;
  return (
    <div className="flex flex-col gap-6">
      <Tabs
        items={[
          { href: "/einstellungen/api-keys", label: "API-Keys" },
          { href: "/einstellungen/sicherheit", label: "Sicherheit" },
          { href: "/einstellungen/erinnerungen", label: "Erinnerungen" },
          ...(calendar ? [{ href: "/einstellungen/kalender", label: "Kalender" }] : []),
          { href: "/einstellungen/app", label: "App" },
        ]}
      />
      {children}
    </div>
  );
}
