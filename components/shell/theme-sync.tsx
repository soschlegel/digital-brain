"use client";

import { useEffect } from "react";

import { THEME_COOKIE, themeAttribute, themeOf, type Theme } from "@/lib/preferences/theme";

/**
 * Gleicht das Cookie des Farbschemas an die gespeicherte Wahl an
 * (lib/preferences/theme.ts): Normalfall nichts zu tun. Nur wenn die Person
 * die Wahl auf einem anderen Gerät geändert hat oder sich im selben Browser
 * jemand anderes angemeldet hat, stimmt das Cookie nicht — dann einmal
 * umstellen (ab dem nächsten Laden steht es schon im Server-HTML).
 */
export function ThemeSync({ theme }: { theme: Theme }) {
  useEffect(() => {
    const raw = document.cookie
      .split("; ")
      .find((c) => c.startsWith(`${THEME_COOKIE}=`))
      ?.slice(THEME_COOKIE.length + 1);
    if (themeOf(raw) === theme && raw !== undefined) return;
    document.cookie = `${THEME_COOKIE}=${theme}; path=/; max-age=31536000; samesite=lax`;
    const attr = themeAttribute(theme);
    if (attr) document.documentElement.dataset.theme = attr;
    else delete document.documentElement.dataset.theme;
  }, [theme]);
  return null;
}
