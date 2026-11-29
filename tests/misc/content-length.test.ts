import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { parseByteRange } from "@/lib/content/http";
import { INTERNAL_LENGTH_HEADER, restoreContentLength } from "@/lib/http/content-length";

describe("parseByteRange", () => {
  it("liest einen Bereich, offenes Ende und Suffix", () => {
    expect(parseByteRange("bytes=0-9", 100)).toEqual({ start: 0, end: 9 });
    expect(parseByteRange("bytes=90-", 100)).toEqual({ start: 90, end: 99 });
    expect(parseByteRange("bytes=-5", 100)).toEqual({ start: 95, end: 99 });
    expect(parseByteRange("bytes=-500", 100)).toEqual({ start: 0, end: 99 });
    expect(parseByteRange("bytes=10-1000", 100)).toEqual({ start: 10, end: 99 });
  });

  it("ignoriert Fehlendes, mehrere Bereiche und fremde Einheiten (ganze Datei)", () => {
    expect(parseByteRange(null, 100)).toBeNull();
    expect(parseByteRange("bytes=0-1,5-6", 100)).toBeNull();
    expect(parseByteRange("items=0-1", 100)).toBeNull();
    expect(parseByteRange("bytes=-", 100)).toBeNull();
  });

  it("meldet unerfüllbare Bereiche (416)", () => {
    expect(parseByteRange("bytes=100-", 100)).toBe("unsatisfiable");
    expect(parseByteRange("bytes=5-2", 100)).toBe("unsatisfiable");
    expect(parseByteRange("bytes=-0", 100)).toBe("unsatisfiable");
    expect(parseByteRange("bytes=0-0", 0)).toBe("unsatisfiable");
  });
});

describe("restoreContentLength (server.ts)", () => {
  let server: Server;
  let base: string;
  beforeAll(async () => {
    server = createServer((req, res) => {
      restoreContentLength(res);
      if (req.url === "/gzip") {
        // Wie eine Komprimierung: dann darf keine (falsche) Länge entstehen.
        const body = gzipSync("hallo welt");
        res.setHeader(INTERNAL_LENGTH_HEADER, "10");
        res.setHeader("Content-Encoding", "gzip");
        res.end(body);
        return;
      }
      if (req.url === "/ohne") {
        res.write("abc");
        res.end("def");
        return;
      }
      res.setHeader(INTERNAL_LENGTH_HEADER, "6");
      res.write("abc");
      res.end("def");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it("setzt Content-Length aus der internen Kopfzeile und entfernt sie", async () => {
    const res = await fetch(`${base}/`);
    expect(res.headers.get("content-length")).toBe("6");
    expect(res.headers.get(INTERNAL_LENGTH_HEADER)).toBeNull();
    expect(res.headers.get("transfer-encoding")).toBeNull();
    expect(await res.text()).toBe("abcdef");
  });

  it("nicht bei komprimierten Antworten, nichts ohne interne Kopfzeile", async () => {
    const gz = await fetch(`${base}/gzip`);
    // Node setzt bei end(body) selbst die echte (komprimierte) Länge — nie die interne.
    expect(gz.headers.get("content-length")).toBe(String(gzipSync("hallo welt").length));
    expect(gz.headers.get(INTERNAL_LENGTH_HEADER)).toBeNull();
    const plain = await fetch(`${base}/ohne`);
    expect(plain.headers.get("content-length")).toBeNull();
    expect(await plain.text()).toBe("abcdef");
  });
});
