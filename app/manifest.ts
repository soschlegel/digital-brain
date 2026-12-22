import type { MetadataRoute } from "next";

/**
 * Web-App-Manifest (/manifest.webmanifest): App installierbar machen
 * (Home-Bildschirm), Verknüpfungen und „Teilen an Digital Brain“ (Web Share
 * Target, nur installierte App unter Android/Chromium). Ohne Anmeldung
 * erreichbar (proxy.ts) — der Browser lädt es ohne Cookies.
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
    // Läuft die App schon, holt ein Link von außen (Mail, Chat, Mitteilung)
    // dieses Fenster nach vorn und navigiert dorthin — statt jedes Mal ein
    // neues App-Fenster zu öffnen (Chromium-Vorgabe auf dem Desktop). Wer
    // „navigate-existing“ nicht kennt, nimmt „auto“.
    launch_handler: { client_mode: ["navigate-existing", "auto"] },
    orientation: "any",
    background_color: "#f6f6f8",
    theme_color: "#eeeff3",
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
      { name: "Neu", short_name: "Neu", description: "Schnelleingabe: Gedanke, Link oder Aufgabe", url: "/?schnellnotiz=1", icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }] },
      // Nimmt gleich auf, wenn am Eingang Sprachnotizen gehen (sonst wie „Neu“) — docs/komponenten/schnelleingang.md.
      { name: "Sprachnotiz", short_name: "Sprache", description: "Gedanken einsprechen", url: "/?schnellnotiz=1&sprache=1", icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }] },
    ],
    // Teilen-Menü des Systems → POST /api/teilen (speichert erst nach Bestätigung, mit festem Eingang direkt dort).
    share_target: {
      action: "/api/teilen",
      method: "POST",
      enctype: "multipart/form-data",
      params: {
        title: "title",
        text: "text",
        url: "url",
        // Ausdrückliche Typen statt "*/*": Ob Android einen reinen Platzhalter
        // annimmt, ist nicht verlässlich — mit konkreten Familien taucht die
        // App sicher im Teilen-Menü für Bilder, Videos, Texte und Dokumente auf.
        files: [
          {
            name: "dateien",
            accept: ["image/*", "video/*", "audio/*", "text/*", "application/pdf", "application/zip", "application/json", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.openxmlformats-officedocument.presentationml.presentation", "application/octet-stream"],
          },
        ],
      },
    },
  };
}
