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

/**
 * Fassung des Worker-Quelltexts. Erhöhen, wenn sich das Verhalten ändert —
 * der Browser vergleicht /sw.js Byte für Byte und installiert nur dann neu
 * (die Build-Kennung allein ändert sich im Entwicklungsbetrieb nicht).
 * 2: Push-Mitteilungen und Klick darauf (Erinnerungen).
 * 3: Klick auf Mitteilung bevorzugt das fokussierte Fenster; ungesteuerte
 *    Fenster navigieren per Nachricht selbst.
 */
export const SW_REVISION = 3;

/** Version aus der Build-Kennung — nur Zeichen, die gefahrlos in JS-Text passen. */
export function cacheVersion(buildId: string | undefined): string {
  const v = (buildId ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  return v || "dev";
}

export function serviceWorkerSource(buildId: string | undefined): string {
  const cache = CACHE_PREFIX + cacheVersion(buildId);
  return `// Digital Brain — Service Worker (lib/pwa/service-worker.ts). Version ${cacheVersion(buildId)}, Fassung ${SW_REVISION}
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

// --- Erinnerungen (Web-Push, docs/komponenten/erinnerungen.md) -------------
// Ziele von Mitteilungen sind nur Pfade dieser App — nie fremde Adressen.
function appPath(u) {
  if (typeof u !== "string" || !u.startsWith("/") || u.startsWith("//") || u.includes("\\\\")) return "/";
  try {
    const x = new URL(u, self.location.origin);
    return x.origin === self.location.origin ? x.pathname + x.search + x.hash : "/";
  } catch {
    return "/";
  }
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  if (!data || typeof data !== "object") data = {};
  const title = typeof data.title === "string" && data.title ? data.title.slice(0, 200) : "Digital Brain";
  const body = typeof data.body === "string" ? data.body.slice(0, 1000) : "";
  const tag = typeof data.tag === "string" && data.tag ? data.tag.slice(0, 100) : "db-erinnerung";
  event.waitUntil(
    self.registration.showNotification(title, { body, tag, icon: "/icons/icon-192.png", data: { url: appPath(data.url) } }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = appPath(event.notification.data && event.notification.data.url);
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      // Vorhandenes Fenster wiederverwenden: das fokussierte zuerst, dann sichtbare.
      const rank = (c) => (c.focused ? 0 : c.visibilityState === "visible" ? 1 : 2);
      const windows = all.filter((c) => new URL(c.url).origin === self.location.origin).sort((a, b) => rank(a) - rank(b));
      for (const c of windows) {
        // Offenes Fenster der App nach vorn holen und an die Stelle springen.
        let focused = c;
        try {
          focused = (await c.focus()) || c;
        } catch {
          // Fokus kann der Browser verweigern — navigiert wird trotzdem.
        }
        let navigated = null;
        try {
          if ("navigate" in focused) navigated = await focused.navigate(url);
        } catch {
          navigated = null;
        }
        // Nicht gesteuertes Fenster (navigate geht nur bei gesteuerten):
        // Die Seite navigiert selbst (components/pwa/same-window-links.tsx).
        if (!navigated) focused.postMessage({ type: "db-navigate", url });
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});
`;
}
