/**
 * Eigener HTTP-Server: startet Next.js (dev und prod) und bedient zusätzlich
 *  - Git Smart-HTTP unter /git/… (Andockstelle lib/git/http.ts) und
 *  - WebSocket-Upgrades unter /api/ws (Andockstelle lib/realtime/upgrade.ts).
 *
 * Diese Datei soll sich durch die Fachbereiche NICHT ändern — sie
 * ersetzen nur die Implementierungen hinter den beiden Andockstellen.
 *
 * Dev:  npm run dev   (tsx server.ts)
 * Prod: npm start     (node dist/server.js, gebündelt von scripts/build-server.mjs)
 */
import "./lib/load-env";

import { createServer } from "node:http";

import next from "next";

import { stampRemoteAddress } from "./lib/client-ip";
import { guardClientAbort } from "./lib/http-abort";
import { restoreContentLength } from "./lib/http/content-length";
import { dropCookiesInForeignFrame } from "./lib/http/origin";
import { GIT_PATH_PREFIX, handleGitHttp } from "./lib/git/http";
import { trackNextEnv } from "./lib/next-env";
import { closeRealtime, handleRealtimeUpgrade, REALTIME_PATH } from "./lib/realtime/upgrade";

const dev = process.env.NODE_ENV !== "production";
const port = Number(process.env.PORT || 3000);
const hostname = process.env.HOSTNAME || (dev ? "localhost" : "0.0.0.0");

function pathOf(url: string | undefined): string {
  try {
    return new URL(url ?? "/", "http://localhost").pathname;
  } catch {
    return "/";
  }
}

async function main() {
  // Nur Dev: Eine geänderte .env darf Next nicht aus dem Tritt bringen (lib/next-env.ts).
  const keepNextEnv = trackNextEnv(dev);
  const app = next({ dev, hostname, port });
  const handle = app.getRequestHandler();
  await app.prepare();
  keepNextEnv();

  const server = createServer((req, res) => {
    const path = pathOf(req.url);
    // Verbindungsadresse für Begrenzungen in Route-Handlern (lib/client-ip.ts).
    stampRemoteAddress(req);
    // Rahmen, den fremdes HTML hierher lenkt, laufen ohne Anmeldung (lib/http/origin.ts).
    dropCookiesInForeignFrame(req.headers);
    // Verbindungsabbruch des Clients darf den Prozess nie als uncaughtException treffen.
    guardClientAbort(req, res);
    // Next.js 16 verwirft Content-Length aus Route-Handlern (lib/http/content-length.ts).
    restoreContentLength(res);
    // ── Andockstelle Git ──────────────────────────────────────────────────
    if (path.startsWith(GIT_PATH_PREFIX)) {
      Promise.resolve(handleGitHttp(req, res)).catch((err) => {
        console.error("[git] Fehler:", err);
        if (!res.headersSent) res.statusCode = 500;
        res.end();
      });
      return;
    }
    handle(req, res).catch((err) => {
      console.error("[server] Fehler:", err);
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    });
  });

  server.on("upgrade", (req, socket, head) => {
    const path = pathOf(req.url);
    // ── Andockstelle WebSocket ────────────────────────────────────────────
    if (path === REALTIME_PATH) {
      Promise.resolve(handleRealtimeUpgrade(req, socket, head)).catch((err) => {
        console.error("[ws] Fehler:", err);
        socket.destroy();
      });
      return;
    }
    // Alles andere (z. B. /_next/hmr im Dev-Modus) bedient Next
    // selbst; in Produktion gibt es dort nichts.
    if (!dev) socket.destroy();
  });

  server.listen(port, hostname, () => {
    console.log(`[server] Digital Brain bereit auf http://${hostname}:${port} (${dev ? "dev" : "prod"})`);
  });

  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`[server] ${signal} empfangen, beende…`);
    const force = setTimeout(() => process.exit(0), 10_000);
    force.unref();
    void closeRealtime()
      .catch(() => undefined)
      .finally(() => {
        server.close(() => process.exit(0));
        server.closeIdleConnections?.();
      });
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((err) => {
  console.error("[server] Start fehlgeschlagen:", err);
  process.exit(1);
});
