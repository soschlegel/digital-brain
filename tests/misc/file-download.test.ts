/**
 * `safeDownload` (lib/bookmarks/fetch-http.ts) ohne Datenbank: Dateien
 * beliebigen Typs als Datenstrom für MCP `url` — nur https, SSRF-Prüfung wie
 * beim Link-Abruf (auch für Weiterleitungen), hartes Größen- und Zeitlimit
 * beim Lesen, Größenangabe der Gegenseite, gepackte Antworten.
 *
 * Netz-Tests gegen einen lokalen HTTP-Server, erlaubt nur über `allowOrigins`.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Readable } from "node:stream";
import { gzipSync } from "node:zlib";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PageFetchError, safeDownload } from "@/lib/bookmarks/fetch-http";

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

let server: Server;
let origin = "";
const routes = new Map<string, Handler>();
const seen: IncomingMessage[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push(req);
    const h = routes.get((req.url ?? "/").split("?")[0]);
    if (h) h(req, res);
    else {
      res.statusCode = 404;
      res.end("fehlt");
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
});

const opts = (extra: Partial<Parameters<typeof safeDownload>[1]> = {}) => ({ allowOrigins: [origin], timeoutMs: 5000, maxBytes: 1024 * 1024, ...extra });

async function readAll(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

async function failure(p: Promise<unknown>): Promise<PageFetchError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PageFetchError);
  return err as PageFetchError;
}

/** Beliebige Binärdaten mit allen Bytewerten. */
const BINARY = Buffer.from(Array.from({ length: 70_000 }, (_, i) => (i * 7 + 3) % 256));

describe("safeDownload", () => {
  it("lädt Binärdaten unverändert als Datenstrom, ohne Cookies, mit Accept-Encoding identity", async () => {
    routes.set("/datei.bin", (req, res) => {
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader("Content-Length", String(BINARY.length));
      res.end(BINARY);
    });
    const before = seen.length;
    const dl = await safeDownload(`${origin}/datei.bin?x=1`, opts());
    expect(dl.contentType).toBe("application/octet-stream");
    expect(dl.declaredBytes).toBe(BINARY.length);
    expect(dl.redirects).toBe(0);
    expect((await readAll(dl.stream)).equals(BINARY)).toBe(true);
    const req = seen[before];
    expect(req.headers.cookie).toBeUndefined();
    expect(req.headers.authorization).toBeUndefined();
    expect(req.headers["accept-encoding"]).toBe("identity");
  });

  it("nur https:// — http und interne Ziele sind ohne Test-Ausnahme gesperrt", async () => {
    expect((await failure(safeDownload("http://example.org/a.pdf", opts({ allowOrigins: [] })))).message).toMatch(/https/);
    expect((await failure(safeDownload(`${origin}/datei.bin`, opts({ allowOrigins: [] })))).kind).toBe("blocked");
    for (const url of ["https://127.0.0.1/a", "https://10.1.2.3/a", "https://169.254.169.254/latest", "https://localhost/a", "https://[::1]/a", "https://intern/a"]) {
      expect((await failure(safeDownload(url, opts({ allowOrigins: [] })))).kind, url).toBe("blocked");
    }
    expect((await failure(safeDownload("https://nutzer:pw@example.org/a", opts()))).kind).toBe("blocked");
    expect((await failure(safeDownload("https://example.org:8443/a", opts()))).kind).toBe("blocked");
    // DNS mit interner Antwort
    const lookup = async () => [{ address: "192.168.1.10", family: 4 }];
    expect((await failure(safeDownload("https://files.example.org/a.pdf", opts({ allowOrigins: [], lookup })))).kind).toBe("blocked");
  });

  it("Weiterleitung auf interne Adresse oder auf http wird blockiert, auf erlaubtes Ziel befolgt", async () => {
    routes.set("/nach-intern", (_req, res) => {
      res.statusCode = 302;
      res.setHeader("Location", "https://10.0.0.1/geheim");
      res.end();
    });
    routes.set("/nach-http", (_req, res) => {
      res.statusCode = 301;
      res.setHeader("Location", "http://example.org/a.pdf");
      res.end();
    });
    routes.set("/weiter", (_req, res) => {
      res.statusCode = 307;
      res.setHeader("Location", "/datei.bin");
      res.end();
    });
    expect((await failure(safeDownload(`${origin}/nach-intern`, opts()))).kind).toBe("blocked");
    expect((await failure(safeDownload(`${origin}/nach-http`, opts()))).message).toMatch(/https/);
    const ok = await safeDownload(`${origin}/weiter`, opts());
    expect(ok.redirects).toBe(1);
    expect(ok.finalUrl).toBe(`${origin}/datei.bin`);
    expect((await readAll(ok.stream)).length).toBe(BINARY.length);
  });

  it("Größenlimit: angekündigt (vor dem Lesen) und beim Lesen ohne Angabe", async () => {
    routes.set("/gross-angekuendigt", (_req, res) => {
      res.setHeader("Content-Length", String(5000));
      res.end(Buffer.alloc(5000));
    });
    routes.set("/gross-chunked", (_req, res) => {
      res.write(Buffer.alloc(3000));
      res.end(Buffer.alloc(3000));
    });
    const declared = await failure(safeDownload(`${origin}/gross-angekuendigt`, opts({ maxBytes: 4000 })));
    expect(declared.kind).toBe("unsupported");
    const dl = await safeDownload(`${origin}/gross-chunked`, opts({ maxBytes: 4000 }));
    const err = await failure(readAll(dl.stream));
    expect(err.message).toMatch(/größer/);
  });

  it("gepackte Antwort: das Entpackte zählt ins Limit (gzip-Bombe)", async () => {
    const bomb = gzipSync(Buffer.alloc(2_000_000));
    routes.set("/bombe", (_req, res) => {
      res.setHeader("Content-Encoding", "gzip");
      res.end(bomb);
    });
    const dl = await safeDownload(`${origin}/bombe`, opts({ maxBytes: 100_000 }));
    expect((await failure(readAll(dl.stream))).message).toMatch(/größer/);
  });

  it("Zeitlimit gilt auch für das Lesen des Körpers", async () => {
    routes.set("/langsam", (_req, res) => {
      res.write(Buffer.alloc(100));
      // Rest kommt nie.
    });
    const dl = await safeDownload(`${origin}/langsam`, opts({ timeoutMs: 300 }));
    const err = await failure(readAll(dl.stream));
    expect(err.message).toMatch(/Zeitlimit/);
  });

  it("Fehlerstatus der Gegenseite", async () => {
    expect((await failure(safeDownload(`${origin}/gibt-es-nicht`, opts()))).status).toBe(404);
  });
});
