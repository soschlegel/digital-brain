import { Tabs } from "@/components/nav-links";

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-6">
      <Tabs
        items={[
          { href: "/einstellungen/api-keys", label: "API-Keys" },
          { href: "/einstellungen/sicherheit", label: "Sicherheit" },
        ]}
      />
      {children}
    </div>
  );
}
