/**
 * Quelltext des Service Workers (/sw.js, ausgeliefert von app/sw.js/route.ts).
 *
 * Bewusst klein und von Hand (kein Workbox). Die App ist angemeldet und
 * datenführend — deshalb gilt:
 *  - Gecacht werden NUR unveränderliche Build-Dateien (/_next/static/…, mit
 *    Inhalts-Hash im Namen), die Icons und die Offline-Seite. Nie Seiten,
 *    nie API-Antworten, nie etwas mit Nutzerdaten.
 *  - Seitenaufrufe (Navigation) gehen immer ans Netz; nur wenn das Netz
 *    fehlt, kommt die Offline-Seite.
 *  - /api/, /git/, Anfragen mit Range-Kopfzeile und alles außer GET fasst
 *    der Worker gar nicht an (WebSocket, Uploads als Datenstrom, Server
 *    Actions, MCP, Downloads, Git-HTTP, Teilen-Ziel laufen wie ohne ihn).
 *  - Jede Version (Build) hat einen eigenen Cache; die neue übernimmt sofort
 *    (skipWaiting/clients.claim) und löscht alte Caches. Da Seiten nie aus
 *    dem Cache kommen, hängt niemand an einem alten Stand fest.
 *
 * Rein (nur Text), damit die Regeln testbar sind (tests/misc/pwa.test.ts).
 */

/** Dateien, die der Worker bei der Installation vorab lädt (ohne Anmeldung erreichbar). */
export const PRECACHE_URLS = [
  "/offline.html",
  "/icons/icon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/maskable-192.png",
  "/icons/maskable-512.png",
  "/icons/apple-touch-icon.png",
] as const;

export const CACHE_PREFIX = "digitalbrain-statisch-";

/** Version aus der Build-Kennung — nur Zeichen, die gefahrlos in JS-Text passen. */
export function cacheVersion(buildId: string | undefined): string {
  const v = (buildId ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  return v || "dev";
}

export function serviceWorkerSource(buildId: string | undefined): string {
  const cache = CACHE_PREFIX + cacheVersion(buildId);
  return `// Digital Brain — Service Worker (lib/pwa/service-worker.ts). Version ${cacheVersion(buildId)}
"use strict";
const CACHE = ${JSON.stringify(cache)};
const PREFIX = ${JSON.stringify(CACHE_PREFIX)};
const PRECACHE = ${JSON.stringify(PRECACHE_URLS)};
const OFFLINE_URL = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      // cache: "reload" — nicht aus dem HTTP-Cache, sondern frisch vom Server.
      await cache.addAll(PRECACHE.map((u) => new Request(u, { cache: "reload", credentials: "omit" })));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key !== CACHE && key.startsWith(PREFIX)) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

/** Pfade, die der Worker nie anfasst (Daten, Streams, Git, MCP, Teilen). */
function untouchable(url, request) {
  if (url.origin !== self.location.origin) return true;
  if (request.method !== "GET") return true;
  if (request.headers.has("range")) return true;
  const p = url.pathname;
  return p.startsWith("/api/") || p.startsWith("/git/") || p === "/sw.js";
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (untouchable(url, request)) return;

  if (request.mode === "navigate") {
    // Netz zuerst, Antwort NIE speichern; nur ohne Netz die Offline-Seite.
    event.respondWith(
      fetch(request).catch(async () => (await caches.match(OFFLINE_URL, { cacheName: CACHE })) || Response.error()),
    );
    return;
  }

  if (url.pathname.startsWith("/_next/static/") || PRECACHE.includes(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const hit = await cache.match(request);
        if (hit) return hit;
        const response = await fetch(request);
        // Nur vollständige, eigene Antworten (kein 206, keine Fehlerseite).
        if (response.status === 200 && response.type === "basic") {
          event.waitUntil(cache.put(request, response.clone()));
        }
        return response;
      })(),
    );
  }
  // Alles andere (z. B. Daten der clientseitigen Navigation) läuft ohne Worker.
});
`;
}
