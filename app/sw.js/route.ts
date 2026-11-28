import { serviceWorkerSource } from "@/lib/pwa/service-worker";

/**
 * Service Worker unter /sw.js (Geltungsbereich „/“). Die Build-Kennung
 * (next.config.mjs → APP_BUILD_ID) macht jede Version zu einem neuen Worker
 * mit eigenem Cache. `no-cache`: Der Browser fragt bei jeder Prüfung nach,
 * damit ein Release sofort ankommt. Ohne Anmeldung erreichbar (middleware.ts).
 */
// Dynamisch: eine statische Route bekäme von Next eine lange Cache-Dauer.
export const dynamic = "force-dynamic";

export function GET() {
  return new Response(serviceWorkerSource(process.env.APP_BUILD_ID), {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "no-cache, max-age=0",
    },
  });
}
