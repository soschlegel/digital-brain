"use client";

import { useEffect, useState } from "react";

import { INSTALL_PROMPT_EVENT } from "./pwa-register";

/**
 * Gemeinsamer Stand „App installieren“ für den Hinweis auf der Übersicht,
 * die Seite Einstellungen → App und den Menüeintrag. Das Ereignis
 * `beforeinstallprompt` fängt `PwaRegister` (Root-Layout) app-weit früh ab
 * und legt es in `window.__dbInstallPrompt`.
 *
 * - `installed`: läuft als installierte App (`display-mode: standalone`).
 * - `prompt`: der Browser bietet die Installation an (Chromium).
 * - `ios`, `android`, `desktop`: kein Angebot — Anleitung je Plattform.
 * - `unknown`: vor dem ersten Rendern im Browser (Server, Hydration).
 */
export type InstallMode = "unknown" | "installed" | "prompt" | "ios" | "android" | "desktop";

export function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: window-controls-overlay)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function isIos(): boolean {
  const ua = navigator.userAgent;
  // iPadOS meldet sich als Mac — mit Touch.
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

export function currentInstallMode(): InstallMode {
  if (isStandalone()) return "installed";
  if (window.__dbInstallPrompt) return "prompt";
  if (isIos()) return "ios";
  if (/Android/i.test(navigator.userAgent)) return "android";
  return "desktop";
}

/** Stand der Installation, folgt Angebot, Installation und Anzeigemodus. */
export function useInstallMode(): InstallMode {
  const [mode, setMode] = useState<InstallMode>("unknown");
  useEffect(() => {
    const update = () => setMode(currentInstallMode());
    update();
    const mq = window.matchMedia("(display-mode: standalone)");
    window.addEventListener(INSTALL_PROMPT_EVENT, update);
    mq.addEventListener("change", update);
    return () => {
      window.removeEventListener(INSTALL_PROMPT_EVENT, update);
      mq.removeEventListener("change", update);
    };
  }, []);
  return mode;
}

/**
 * Zeigt den Installationsdialog des Browsers. Das Angebot gilt nur einmal —
 * danach (angenommen oder nicht) ist es verbraucht. Ergebnis: angenommen?
 */
export async function promptInstall(): Promise<boolean> {
  const p = window.__dbInstallPrompt;
  if (!p) return false;
  await p.prompt();
  const choice = await p.userChoice.catch(() => null);
  window.__dbInstallPrompt = null;
  window.dispatchEvent(new Event(INSTALL_PROMPT_EVENT));
  return choice?.outcome === "accepted";
}
