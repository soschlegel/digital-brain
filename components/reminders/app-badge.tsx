"use client";

import { useEffect } from "react";

type BadgeNavigator = Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };

/**
 * Zähler am Symbol der installierten App (Badging API, nur wo vorhanden —
 * z. B. Chrome/Edge am PC, Android je nach Startbildschirm). Nur wenn die
 * Person es unter „Einstellungen → Erinnerungen“ eingeschaltet hat; sonst
 * wird ein alter Zähler entfernt.
 */
export function AppBadge({ count, enabled }: { count: number; enabled: boolean }) {
  useEffect(() => {
    const nav = navigator as BadgeNavigator;
    if (typeof nav.setAppBadge !== "function") return;
    const run = enabled && count > 0 ? nav.setAppBadge(count) : nav.clearAppBadge?.();
    void run?.catch(() => undefined);
  }, [count, enabled]);
  return null;
}
