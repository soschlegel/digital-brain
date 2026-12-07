import { Tabs } from "@/components/nav-links";
import { googleCalendarAvailability } from "@/lib/calendar/google/config";
import { isMailInboxEnabled } from "@/lib/mail/settings";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  // „Kalender“ erst, wenn Google eingerichtet und in der Verwaltung eingeschaltet ist;
  // „Posteingang“ erst, wenn ein Admin ihn eingeschaltet hat.
  const [calendar, mail] = await Promise.all([googleCalendarAvailability().then((c) => c.available), isMailInboxEnabled()]);
  return (
    <div className="flex flex-col gap-6">
      <Tabs
        items={[
          { href: "/einstellungen/api-keys", label: "API-Keys" },
          { href: "/einstellungen/sicherheit", label: "Sicherheit" },
          { href: "/einstellungen/erinnerungen", label: "Erinnerungen" },
          ...(calendar ? [{ href: "/einstellungen/kalender", label: "Kalender" }] : []),
          ...(mail ? [{ href: "/einstellungen/posteingang", label: "Posteingang" }] : []),
          { href: "/einstellungen/app", label: "App" },
        ]}
      />
      {children}
    </div>
  );
}
