"use client";

import { useEffect, useState } from "react";

import { INSTALL_PROMPT_EVENT } from "./pwa-register";

export const INSTALL_HINT_KEY = "db-installieren-hinweis";

type Mode = "hidden" | "prompt" | "ios";

function isStandalone(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function isIos(): boolean {
  const ua = navigator.userAgent;
  // iPadOS meldet sich als Mac — mit Touch.
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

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
 * installierten App nie.
 */
export function InstallHint() {
  const [mode, setMode] = useState<Mode>("hidden");

  useEffect(() => {
    const update = () => {
      if (isStandalone() || hintDismissed()) return setMode("hidden");
      if (window.__dbInstallPrompt) return setMode("prompt");
      setMode(isIos() ? "ios" : "hidden");
    };
    update();
    window.addEventListener(INSTALL_PROMPT_EVENT, update);
    return () => window.removeEventListener(INSTALL_PROMPT_EVENT, update);
  }, []);

  if (mode === "hidden") return null;

  const dismiss = () => {
    try {
      localStorage.setItem(INSTALL_HINT_KEY, "aus");
    } catch {
      // ohne Speicher nur für diesen Aufruf ausblenden
    }
    setMode("hidden");
  };

  const install = async () => {
    const p = window.__dbInstallPrompt;
    if (!p) return;
    await p.prompt();
    // Das Angebot gilt nur einmal — danach (angenommen oder nicht) ausblenden.
    await p.userChoice.catch(() => null);
    window.__dbInstallPrompt = null;
    setMode("hidden");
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
          <button type="button" className="btn-primary" onClick={() => void install()}>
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
