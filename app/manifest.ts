import type { MetadataRoute } from "next";

/**
 * Web-App-Manifest (/manifest.webmanifest): App installierbar machen
 * (Home-Bildschirm), Verknüpfungen und „Teilen an Digital Brain“ (Web Share
 * Target, nur installierte App unter Android/Chromium). Ohne Anmeldung
 * erreichbar (middleware.ts) — der Browser lädt es ohne Cookies.
 * Details: docs/komponenten/mobil-pwa.md.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Digital Brain",
    short_name: "Brain",
    description: "Persönliche Wissensablage: Notizen, Dateien, Suche und Transfer zwischen deinen Geräten.",
    lang: "de",
    dir: "ltr",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#f8f8f7",
    theme_color: "#ffffff",
    categories: ["productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icons/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    shortcuts: [
      { name: "Suche", url: "/suche", icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }] },
      { name: "Transfer", url: "/transfer", icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }] },
      { name: "Schnellnotiz", url: "/?schnellnotiz=1", icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }] },
    ],
    // Teilen-Menü des Systems → POST /api/teilen (speichert erst nach Bestätigung).
    share_target: {
      action: "/api/teilen",
      method: "POST",
      enctype: "multipart/form-data",
      params: {
        title: "title",
        text: "text",
        url: "url",
        files: [{ name: "dateien", accept: ["*/*"] }],
      },
    },
  };
}
