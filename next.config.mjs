import { randomUUID } from "node:crypto";

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Kennung dieses Builds, beim Bauen fest eingesetzt: Der Service Worker
  // (/sw.js) wird damit je Release ein neuer, mit eigenem Cache.
  env: { APP_BUILD_ID: process.env.APP_BUILD_ID || randomUUID() },
  // Eigener Build-Ordner für den E2E-Server (scripts/e2e.mjs), damit er
  // neben dem Dev-Server laufen kann.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  // Nur Entwicklungsserver: Next lehnt HMR-Verbindungen fremder Herkunft ab, und
  // für Next ist auch 127.0.0.1 fremd (es kennt nur localhost). Der Browser lädt
  // die Seite dann nach 12 Fehlversuchen neu, rund alle 40 s, endlos (#144).
  allowedDevOrigins: ["127.0.0.1"],
  // Nur Entwicklungsserver: Aus dem Zwischenspeicher des vorigen Starts gerät
  // Turbopack ab Next 16.4 gelegentlich in eine Schleife („HMR hash mismatch“), die
  // Seite lädt mehrmals je Sekunde neu (#144). Ohne ihn übersetzt jeder Start neu.
  // Wieder entfernen, sobald vercel/next.js#100267 behoben ist.
  experimental: { turbopackFileSystemCacheForDev: false },
  // Pakete mit nativen Teilen bzw. großen Node-Abhängigkeiten nicht
  // mitbündeln; sie werden zur Laufzeit aus node_modules geladen.
  serverExternalPackages: ["@huggingface/transformers", "onnxruntime-node", "pg", "unpdf", "mammoth", "shiki"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
      {
        // Öffentliche Teilen-Links (docs/komponenten/teilen-links.md): Das Token
        // steht in der Adresse — kein Referrer an andere Seiten, nicht indexieren.
        // Später eingetragen, deshalb gilt dieser Wert statt "same-origin".
        source: "/s/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      // HTML-Vorschau: im Rahmen der eigenen Seite, ohne Referrer. Muss hier stehen,
      // weil Next die Werte von oben nicht durch die eines Route-Handlers ersetzt;
      // gleich mit HTML_PREVIEW_HEADERS in lib/csp.ts (tests/misc/next-config.test.ts).
      ...["/api/files/:fileId/vorschau", "/s/:token/vorschau/:fileId", "/s/vorschau/:ticket"].map((source) => ({
        source,
        headers: [
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      })),
    ];
  },
};

export default nextConfig;
