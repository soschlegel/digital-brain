"use client";

import { useState } from "react";

import { promptInstall, useInstallMode } from "./install-state";

const STEPS: Record<"ios" | "android" | "desktop", { title: string; steps: string[] }> = {
  ios: {
    title: "iPhone und iPad (Safari)",
    steps: ["Diese Seite in Safari öffnen.", "Unten (iPad: oben) auf „Teilen“ tippen.", "„Zum Home-Bildschirm“ wählen und „Hinzufügen“ tippen."],
  },
  android: {
    title: "Android (Chrome, Edge, Samsung Internet)",
    steps: ["Rechts oben das Browsermenü (⋮) öffnen.", "„App installieren“ bzw. „Zum Startbildschirm hinzufügen“ wählen.", "Bestätigen — das Symbol erscheint auf dem Startbildschirm."],
  },
  desktop: {
    title: "Computer (Chrome oder Edge)",
    steps: [
      "In der Adressleiste rechts auf das Symbol „App installieren“ (Bildschirm mit Pfeil) klicken.",
      "Alternativ im Browsermenü: Chrome „Streamen, speichern und teilen → Seite als App installieren“, Edge „Apps → Diese Website als App installieren“.",
      "Firefox und Safari am Mac bieten das je nach Version nicht oder nur eingeschränkt an.",
    ],
  },
};

function Steps({ which }: { which: "ios" | "android" | "desktop" }) {
  const s = STEPS[which];
  return (
    <div>
      <p className="font-medium">{s.title}</p>
      <ol className="mt-1 list-decimal pl-5 text-sm">
        {s.steps.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ol>
    </div>
  );
}

/**
 * Einstellungen → App: Installation jederzeit von Hand starten. Hat der
 * Browser ein Angebot geliefert (`beforeinstallprompt`, Chromium), öffnet
 * der Knopf den Dialog des Browsers; sonst steht die passende Anleitung da,
 * die übrigen zum Aufklappen. In der installierten App: „Bereits installiert“.
 */
export function InstallApp() {
  const mode = useInstallMode();
  const [declined, setDeclined] = useState(false);
  const guide: "ios" | "android" | "desktop" = mode === "ios" || mode === "android" ? mode : "desktop";
  const others = (["android", "ios", "desktop"] as const).filter((w) => w !== guide);

  return (
    <div className="flex flex-col gap-3" data-testid="install-app" data-mode={mode}>
      {mode === "installed" ? (
        <p className="text-sm" data-testid="install-app-installed">
          <strong>Bereits installiert.</strong> Du nutzt Digital Brain gerade als App.
        </p>
      ) : (
        <>
          {mode === "prompt" && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  void promptInstall().then((ok) => setDeclined(!ok));
                }}
              >
                App installieren
              </button>
              <span className="text-sm text-muted">Dein Browser bietet die Installation direkt an.</span>
            </div>
          )}
          {declined && <p className="text-sm text-muted">Nicht installiert. Über die Anleitung unten geht es jederzeit auch von Hand.</p>}
          {mode !== "prompt" && (
            <p className="text-sm text-muted">Dein Browser bietet die Installation hier nicht direkt an — so geht es von Hand:</p>
          )}
          <Steps which={guide} />
          <details className="text-sm">
            <summary className="cursor-pointer text-muted">Andere Geräte</summary>
            <div className="mt-2 flex flex-col gap-3">
              {others.map((w) => (
                <Steps key={w} which={w} />
              ))}
            </div>
          </details>
        </>
      )}
    </div>
  );
}
