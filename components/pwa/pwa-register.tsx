"use client";

import { useEffect } from "react";

/** Vom Browser angebotene Installation (Chromium), bis die Seite sie braucht. */
export type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

declare global {
  interface Window {
    __dbInstallPrompt?: InstallPromptEvent | null;
  }
}

export const INSTALL_PROMPT_EVENT = "db-install-prompt";

/**
 * Meldet den Service Worker an (/sw.js, nur im Produktions-Build — im
 * Entwicklungsserver ändern sich Build-Dateien ohne neuen Namen, dort wird
 * ein alter Worker abgemeldet) und merkt sich `beforeinstallprompt`, damit
 * der Installieren-Hinweis (install-hint.tsx) ihn auch später nutzen kann.
 */
export function PwaRegister() {
  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      window.__dbInstallPrompt = e as InstallPromptEvent;
      window.dispatchEvent(new Event(INSTALL_PROMPT_EVENT));
    };
    const onInstalled = () => {
      window.__dbInstallPrompt = null;
      window.dispatchEvent(new Event(INSTALL_PROMPT_EVENT));
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);

    // Öffentliche Teilen-Links (/s/…): Besucher ohne Konto bekommen keinen Service Worker aufgedrängt.
    if ("serviceWorker" in navigator && !window.location.pathname.startsWith("/s/")) {
      if (process.env.NODE_ENV === "production") {
        // updateViaCache "none": /sw.js nie aus dem HTTP-Cache prüfen.
        navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => undefined);
      } else {
        void navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => void r.unregister()));
      }
    }
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);
  return null;
}
