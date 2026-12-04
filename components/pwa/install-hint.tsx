"use client";

import { useEffect, useState } from "react";

import { promptInstall, useInstallMode } from "./install-state";

export const INSTALL_HINT_KEY = "db-installieren-hinweis";

function hintDismissed(): boolean {
  try {
    return localStorage.getItem(INSTALL_HINT_KEY) === "aus";
  } catch {
    return false;
  }
}

/**
 * Dezenter Hinweis „App installieren“ (Übersicht): Wo der Browser die
 * Installation anbietet (Chromium: beforeinstallprompt), ein Knopf; auf
 * iOS (kein solches Ereignis) eine kurze Anleitung „Zum Home-Bildschirm“.
 * Abschaltbar („Nicht mehr zeigen“, im Browser gemerkt); in der
 * installierten App nie. Dauerhaft erreichbar bleibt die Installation unter
 * Einstellungen → App (install-app.tsx).
 */
export function InstallHint() {
  const mode = useInstallMode();
  const [dismissed, setDismissed] = useState(true);
  useEffect(() => setDismissed(hintDismissed()), []);

  const shown = mode === "prompt" || mode === "ios";
  if (!shown || dismissed) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(INSTALL_HINT_KEY, "aus");
    } catch {
      // ohne Speicher nur für diesen Aufruf ausblenden
    }
    setDismissed(true);
  };

  return (
    <aside className="card flex flex-wrap items-center gap-3 text-sm" data-testid="install-hint" data-mode={mode}>
      {/* eslint-disable-next-line @next/next/no-img-element -- statisches Icon */}
      <img src="/icons/icon.svg" alt="" width={32} height={32} className="h-8 w-8 shrink-0" />
      {/* Mindestbreite: Auf dem Handy rutschen die Knöpfe in die nächste
          Zeile, statt den Text auf ein Wort je Zeile zusammenzudrücken. */}
      <p className="min-w-[12rem] flex-1">
        {mode === "prompt" ? (
          <>Digital Brain als App installieren — eigenes Symbol, ohne Browserleiste, „Teilen an Digital Brain“ unter Android.</>
        ) : (
          <>
            Als App auf den Home-Bildschirm: in Safari unten auf <span className="font-medium">Teilen</span> tippen, dann{" "}
            <span className="font-medium">„Zum Home-Bildschirm“</span>.
          </>
        )}
      </p>
      <div className="flex flex-wrap gap-2 max-sm:w-full">
        {mode === "prompt" && (
          <button type="button" className="btn-primary" onClick={() => void promptInstall()}>
            Installieren
          </button>
        )}
        <button type="button" className="btn" onClick={dismiss}>
          Nicht mehr zeigen
        </button>
      </div>
    </aside>
  );
}
