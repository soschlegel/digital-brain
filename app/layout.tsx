import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";

import { PwaRegister } from "@/components/pwa/pwa-register";
import { THEME_COOKIE, themeAttribute, themeOf } from "@/lib/preferences/theme";

import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Digital Brain", template: "%s · Digital Brain" },
  description: "Persönliche Wissensablage mit semantischer Suche",
  // Installierbare App (Manifest: app/manifest.ts, docs/komponenten/mobil-pwa.md).
  applicationName: "Digital Brain",
  icons: {
    icon: [{ url: "/icons/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  appleWebApp: { capable: true, title: "Digital Brain", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Randlos auf Geräten mit Notch/Home-Leiste; Kopf- und untere Leiste
  // halten die Ränder über env(safe-area-inset-*) selbst frei.
  viewportFit: "cover",
  // Android: Die Bildschirmtastatur verkleinert das Layout (statt es nur zu
  // überdecken) — Editoren und Eingaben bleiben sichtbar.
  interactiveWidget: "resizes-content",
  colorScheme: "light dark",
  // Browser-/Statusleiste in der Farbe der Leisten (--sidebar, app/globals.css).
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eeeff3" },
    { media: "(prefers-color-scheme: dark)", color: "#1a1c22" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Farbschema je Person (lib/preferences/theme.ts): schon im ersten HTML,
  // damit nichts flackert. Ohne feste Wahl entscheidet prefers-color-scheme.
  const theme = themeAttribute(themeOf((await cookies()).get(THEME_COOKIE)?.value));
  return (
    <html lang="de" data-theme={theme}>
      <body className="min-h-screen">
        {children}
        <PwaRegister />
      </body>
    </html>
  );
}
