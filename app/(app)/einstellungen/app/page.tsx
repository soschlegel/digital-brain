import type { Metadata } from "next";

import { HelpLink } from "@/components/HelpLink";
import { InstallApp } from "@/components/pwa/install-app";
import { requirePageActor } from "@/lib/auth/session";

export const metadata: Metadata = { title: "App" };

/** Einstellungen → App: Installation von Hand starten (docs/komponenten/mobil-pwa.md). */
export default async function AppSettingsPage() {
  await requirePageActor();
  return (
    <div className="flex flex-col gap-6">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">App</h1>
          <HelpLink to="appInstallieren" />
        </div>
        <p className="muted">
          Digital Brain lässt sich wie eine App installieren: eigenes Symbol auf dem Home-Bildschirm bzw. im Startmenü, eigenes Fenster ohne Browserleiste
          und unter Android „Teilen an Digital Brain“.
        </p>
      </div>
      <section className="card flex flex-col gap-3 max-w-2xl">
        <h2 className="font-semibold">App installieren</h2>
        <InstallApp />
      </section>
    </div>
  );
}
