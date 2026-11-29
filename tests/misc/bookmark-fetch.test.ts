/**
 * Abruf der Zielseiten ohne Datenbank: SSRF-Prüfung (Adressen, Ports,
 * Namen, DNS mit internen Antworten, IPv4-in-IPv6, NAT64), Weiterleitungen
 * auf interne Ziele, Festnageln der geprüften Adresse (Rebinding), Zeit- und
 * Größenlimit (auch gzip-Bombe), Inhaltstypen, Statuscodes, keine Cookies,
 * Zeichensätze und Textgewinnung aus HTML.
 *
 * Netz-Tests gegen einen lokalen HTTP-Server; erlaubt ist er nur über
 * `allowOrigins` (dieselbe Ausnahme, die E2E über BOOKMARK_FETCH_TEST_ORIGIN nutzt).
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { checkTarget, PageFetchError, safeFetch, testAllowedOrigins } from "@/lib/bookmarks/fetch-http";
import { capText, cleanText, decodeBody, extractPage, htmlToPageText, sniffMetaCharset } from "@/lib/bookmarks/page-text";
import { bookmarkIndexDocument, neutralizeMarkdown, PAGE_CONTENT_HEADING } from "@/lib/bookmarks/source";
import { chunkDocument } from "@/lib/rag/chunk";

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

const local = () => ({ allowOrigins: [origin] });

async function fetchError(p: Promise<unknown>): Promise<PageFetchError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(PageFetchError);
  return err as PageFetchError;
}

describe("SSRF-Prüfung der Zieladresse", () => {
  const internal = [
    "http://127.0.0.1/",
    "http://127.1.2.3/x",
    "http://0x7f000001/", // vom URL-Parser zu 127.0.0.1 normalisiert
    "http://2130706433/",
    "http://0.0.0.0/",
    "http://10.1.2.3/",
    "http://172.16.0.1/",
    "http://192.168.178.1/",
    "http://169.254.169.254/latest/meta-data/", // Cloud-Metadaten
    "http://100.64.0.1/", // CGNAT
    "http://224.0.0.1/",
    "http://[::1]/",
    "http://[::]/",
    "http://[::ffff:127.0.0.1]/",
    "http://[::ffff:a9fe:a9fe]/", // 169.254.169.254 als IPv4-mapped
    "http://[64:ff9b::a00:1]/", // NAT64 → 10.0.0.1
    "http://[2002:c0a8:0101::1]/", // 6to4 → 192.168.1.1
    "http://[fe80::1]/",
    "http://[fc00::1]/",
    "http://[fd12:3456::1]/",
    "http://localhost/",
    "http://app.localhost/",
    "http://nas.local/",
    "http://dienst.internal/",
    "http://router.home.arpa/",
    "http://intranet/",
  ];
  it.each(internal)("lehnt %s ab", async (u) => {
    const err = await fetchError(checkTarget(u, { lookup: async () => [{ address: "93.184.215.14", family: 4 }] }));
    expect(err.kind).toBe("blocked");
  });

  it("nur http/https, ohne Zugangsdaten, nur Standard-Port", async () => {
    for (const u of ["ftp://example.org/", "file:///etc/passwd", "gopher://example.org/", "https://user:pw@example.org/", "https://example.org:8443/", "http://example.org:22/", "http://example.org:443/"]) {
      expect((await fetchError(checkTarget(u, { lookup: async () => [{ address: "93.184.215.14", family: 4 }] }))).kind, u).toBe("blocked");
    }
    const ok = await checkTarget("https://example.org:443/a#frag", { lookup: async () => [{ address: "93.184.215.14", family: 4 }] });
    expect(ok.url.toString()).toBe("https://example.org/a");
    expect(ok.addresses).toEqual([{ address: "93.184.215.14", family: 4 }]);
  });

  it("DNS: jede aufgelöste Adresse muss öffentlich sein (auch gemischt, auch IPv6)", async () => {
    const mixed = async () => [
      { address: "93.184.215.14", family: 4 },
      { address: "10.0.0.5", family: 4 },
    ];
    expect((await fetchError(checkTarget("https://example.org/", { lookup: mixed }))).kind).toBe("blocked");
    const v6 = async () => [{ address: "::ffff:192.168.0.1", family: 6 }];
    expect((await fetchError(checkTarget("https://example.org/", { lookup: v6 }))).kind).toBe("blocked");
    const pub = await checkTarget("https://example.org/", {
      lookup: async () => [
        { address: "2606:2800:21f:cb07:6820:80da:af6b:8b2c", family: 6 },
        { address: "93.184.215.14", family: 4 },
      ],
    });
    expect(pub.addresses.map((a) => a.family)).toEqual([6, 4]);
  });

  it("DNS-Fehler und leere Antwort: vorübergehend fehlgeschlagen, nicht blockiert", async () => {
    const e1 = await fetchError(
      checkTarget("https://gibt-es-nicht.example/", {
        lookup: async () => {
          throw new Error("ENOTFOUND");
        },
      }),
    );
    expect(e1).toMatchObject({ kind: "failed", transient: true });
    const e2 = await fetchError(checkTarget("https://leer.example/", { lookup: async () => [] }));
    expect(e2).toMatchObject({ kind: "failed", transient: true });
  });

  it("Test-Ausnahme nur mit Test-Datenbank und nur für 127.0.0.1 mit Port", () => {
    const db = "postgresql://u:p@localhost:5433/digitalbrain_x_test";
    expect(testAllowedOrigins({ BOOKMARK_FETCH_TEST_ORIGIN: "http://127.0.0.1:4567", DATABASE_URL: db })).toEqual(["http://127.0.0.1:4567"]);
    expect(testAllowedOrigins({ BOOKMARK_FETCH_TEST_ORIGIN: "http://127.0.0.1:4567", DATABASE_URL: "postgresql://u:p@localhost:5433/digitalbrain" })).toEqual([]);
    expect(testAllowedOrigins({ BOOKMARK_FETCH_TEST_ORIGIN: "http://10.0.0.1:4567", DATABASE_URL: db })).toEqual([]);
    expect(testAllowedOrigins({ BOOKMARK_FETCH_TEST_ORIGIN: "http://localhost:4567", DATABASE_URL: db })).toEqual([]);
    expect(testAllowedOrigins({ BOOKMARK_FETCH_TEST_ORIGIN: "https://127.0.0.1:4567", DATABASE_URL: db })).toEqual([]);
    expect(testAllowedOrigins({ DATABASE_URL: db })).toEqual([]);
  });

  it("ohne Ausnahme ist auch der lokale Test-Server gesperrt", async () => {
    routes.set("/geheim", (_q, s) => s.end("intern"));
    const before = seen.length;
    expect((await fetchError(safeFetch(`${origin}/geheim`))).kind).toBe("blocked");
    expect(seen.length).toBe(before);
  });
});

describe("Abruf gegen lokalen Server", () => {
  it("liefert HTML mit Zeichensatz, sendet neutralen User-Agent, keine Cookies, keinen Referer", async () => {
    routes.set("/seite", (_q, s) => {
      s.setHeader("Content-Type", "text/html; charset=ISO-8859-1");
      s.end(Buffer.from("<title>Grüße</title><p>Äpfel</p>", "latin1"));
    });
    const r = await safeFetch(`${origin}/seite#teil`, local());
    expect(r).toMatchObject({ status: 200, contentType: "text/html", charset: "iso-8859-1", finalUrl: `${origin}/seite`, redirects: 0 });
    const req = seen.at(-1)!;
    expect(req.headers["user-agent"]).toBe("Mozilla/5.0 (compatible; DigitalBrain-Linkabruf/1.0)");
    expect(req.headers.cookie).toBeUndefined();
    expect(req.headers.referer).toBeUndefined();
    const page = await extractPage(r.body, r.contentType, r.charset);
    expect(page).toMatchObject({ ok: true, page: { title: "Grüße", text: "Äpfel" } });
  });

  it("folgt Weiterleitungen einzeln, ohne Cookies mitzunehmen", async () => {
    routes.set("/a", (_q, s) => {
      s.statusCode = 302;
      s.setHeader("Set-Cookie", "sitzung=geheim");
      s.setHeader("Location", "/b?x=1");
      s.end();
    });
    routes.set("/b", (_q, s) => {
      s.statusCode = 301;
      s.setHeader("Location", `${origin}/ziel`);
      s.end();
    });
    routes.set("/ziel", (_q, s) => {
      s.setHeader("Content-Type", "text/plain");
      s.end("angekommen");
    });
    const r = await safeFetch(`${origin}/a`, local());
    expect(r).toMatchObject({ finalUrl: `${origin}/ziel`, redirects: 2 });
    expect(r.body.toString()).toBe("angekommen");
    expect(seen.at(-1)!.headers.cookie).toBeUndefined();
  });

  it("Weiterleitung auf interne Adressen, fremde Ports oder andere Schemata wird blockiert", async () => {
    for (const target of ["http://10.0.0.1/admin", "http://169.254.169.254/latest/meta-data/", "http://[::1]/", "http://127.0.0.1:1/", "file:///etc/passwd", "http://localhost/"]) {
      routes.set("/umleitung", (_q, s) => {
        s.statusCode = 307;
        s.setHeader("Location", target);
        s.end();
      });
      expect((await fetchError(safeFetch(`${origin}/umleitung`, local()))).kind, target).toBe("blocked");
    }
  });

  it("zu viele Weiterleitungen und Schleifen enden mit Fehler", async () => {
    routes.set("/kreis", (_q, s) => {
      s.statusCode = 302;
      s.setHeader("Location", "/kreis");
      s.end();
    });
    const err = await fetchError(safeFetch(`${origin}/kreis`, { ...local(), maxRedirects: 3 }));
    expect(err.kind).toBe("failed");
    expect(err.message).toContain("Zu viele Weiterleitungen");
  });

  it("Rebinding: verbunden wird nur mit der geprüften Adresse, DNS wird nicht erneut gefragt", async () => {
    let calls = 0;
    // Erste Antwort öffentlich (nicht erreichbar), jede weitere zeigte auf den lokalen Server.
    const lookup = async () => {
      calls++;
      return calls === 1 ? [{ address: "100.63.255.254", family: 4 }] : [{ address: "127.0.0.1", family: 4 }];
    };
    routes.set("/", (_q, s) => s.end("hätte nie ankommen dürfen"));
    const before = seen.length;
    const err = await fetchError(safeFetch("http://rebind.example/", { lookup, timeoutMs: 400 }));
    expect(err.kind).toBe("failed");
    expect(calls).toBe(1);
    expect(seen.length).toBe(before);
  });

  it("Größenlimit: angekündigt, beim Lesen überschritten und als gzip-Bombe", async () => {
    routes.set("/gross-angekuendigt", (_q, s) => {
      s.setHeader("Content-Type", "text/html");
      s.setHeader("Content-Length", String(10_000));
      s.end("x".repeat(10_000));
    });
    expect((await fetchError(safeFetch(`${origin}/gross-angekuendigt`, { ...local(), maxBytes: 1000 }))).kind).toBe("unsupported");

    routes.set("/gross-gestreamt", (_q, s) => {
      s.setHeader("Content-Type", "text/plain");
      s.write("y".repeat(800));
      s.write("y".repeat(800));
      s.end();
    });
    const e2 = await fetchError(safeFetch(`${origin}/gross-gestreamt`, { ...local(), maxBytes: 1000 }));
    expect(e2.kind).toBe("unsupported");
    expect(e2.message).toContain("größer");

    const bomb = gzipSync(Buffer.alloc(5 * 1024 * 1024, 0x20));
    routes.set("/bombe", (_q, s) => {
      s.setHeader("Content-Type", "text/html");
      s.setHeader("Content-Encoding", "gzip");
      s.end(bomb);
    });
    expect(bomb.length).toBeLessThan(100_000);
    expect((await fetchError(safeFetch(`${origin}/bombe`, { ...local(), maxBytes: 200_000 }))).kind).toBe("unsupported");

    routes.set("/gzip-ok", (_q, s) => {
      s.setHeader("Content-Type", "text/plain; charset=utf-8");
      s.setHeader("Content-Encoding", "gzip");
      s.end(gzipSync(Buffer.from("entpackt ✓")));
    });
    expect((await safeFetch(`${origin}/gzip-ok`, local())).body.toString("utf8")).toBe("entpackt ✓");
  });

  it("Zeitlimit: hängende Antwort bricht ab (vorübergehender Fehler)", async () => {
    routes.set("/haengt", (_q, s) => {
      s.setHeader("Content-Type", "text/html");
      s.write("<p>Anfang");
      // kein end()
    });
    const t0 = Date.now();
    const err = await fetchError(safeFetch(`${origin}/haengt`, { ...local(), timeoutMs: 300 }));
    expect(err).toMatchObject({ kind: "failed", transient: true });
    expect(err.message).toContain("Zeitlimit");
    expect(Date.now() - t0).toBeLessThan(3000);
  });

  it("Inhaltstypen: nur HTML, XHTML, Text, PDF", async () => {
    for (const [type, ok] of [
      ["text/html; charset=utf-8", true],
      ["application/xhtml+xml", true],
      ["text/plain", true],
      ["application/pdf", true],
      ["image/png", false],
      ["application/json", false],
      ["text/javascript", false],
      ["application/octet-stream", false],
      ["", false],
    ] as const) {
      routes.set("/typ", (_q, s) => {
        if (type) s.setHeader("Content-Type", type);
        else s.removeHeader("Content-Type");
        s.end("inhalt");
      });
      if (ok) expect((await safeFetch(`${origin}/typ`, local())).status, type).toBe(200);
      else expect((await fetchError(safeFetch(`${origin}/typ`, local()))).kind, type).toBe("unsupported");
    }
  });

  it("Statuscodes: 404 endgültig, 503 und 429 vorübergehend", async () => {
    for (const [status, transient] of [
      [404, false],
      [403, false],
      [410, false],
      [503, true],
      [429, true],
    ] as const) {
      routes.set("/status", (_q, s) => {
        s.statusCode = status;
        s.end("x");
      });
      const err = await fetchError(safeFetch(`${origin}/status`, local()));
      expect(err, String(status)).toMatchObject({ kind: "failed", transient });
    }
  });
});

describe("Zeichensätze", () => {
  it("BOM vor Kopfzeile vor Meta, sonst UTF-8, sonst Windows-1252", () => {
    const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("<p>Grüße</p>", "utf16le")]);
    expect(decodeBody(utf16, "iso-8859-1", true)).toMatchObject({ text: "<p>Grüße</p>", encoding: "utf-16le" });
    const meta = Buffer.from('<meta charset="windows-1252"><p>Gr\xfc\xdfe</p>', "latin1");
    expect(decodeBody(meta, null, true).text).toContain("Grüße");
    expect(sniffMetaCharset(Buffer.from('<meta http-equiv="Content-Type" content="text/html; charset=ISO-8859-15">'))).toBe("iso-8859-15");
    // Kopfzeile schlägt Meta
    expect(decodeBody(Buffer.from('<meta charset="iso-8859-1"><p>Grüße</p>', "utf8"), "utf-8", true).text).toContain("Grüße");
    // Ohne Angabe: UTF-8, ungültiges UTF-8 → Windows-1252
    expect(decodeBody(Buffer.from("Grüße €", "utf8"), null, true).text).toBe("Grüße €");
    expect(decodeBody(Buffer.from([0x47, 0x72, 0xfc, 0xdf, 0x65, 0x20, 0x80]), null, false).text).toBe("Grüße €");
    // Unbekannte Angabe wird ignoriert
    expect(decodeBody(Buffer.from("Grüße", "utf8"), "x-quatsch", false).text).toBe("Grüße");
  });
});

describe("Text aus HTML", () => {
  it("Titel, Beschreibung, sichtbarer Text ohne Skripte, Stile, Navigation, Versteckte", () => {
    const html = `<!doctype html><html><head><title> Mein  Titel &amp; mehr </title>
      <meta name="description" content="Kurze &quot;Beschreibung&quot;">
      <style>body{color:red}</style><script>alert("x")</script></head>
      <body><nav><a href="/">Start</a> <a href="/b">Blog</a></nav>
      <header><h1>Seitenkopf</h1></header>
      <div hidden>versteckt</div><div aria-hidden="true">auch versteckt</div><span style="display:none">weg</span>
      <h2>Abschnitt</h2><p>Erster&nbsp;Absatz mit <b>fett</b>
      und Umbruch.</p><ul><li>Eins</li><li>Zwei</li></ul>
      <noscript>Bitte JavaScript</noscript><form><input value="x"><button>Senden</button></form>
      <pre>  eingerückt
  bleibt</pre><footer>Impressum</footer><script>var s = "</p>";</script></body></html>`;
    const p = htmlToPageText(html);
    expect(p.title).toBe("Mein Titel & mehr");
    expect(p.description).toBe('Kurze "Beschreibung"');
    expect(p.text).toContain("Abschnitt");
    expect(p.text).toContain("Erster Absatz mit fett und Umbruch.");
    expect(p.text).toContain("- Eins\n- Zwei");
    expect(p.text).toContain("eingerückt");
    for (const absent of ["alert", "color:red", "Start", "Blog", "Seitenkopf", "versteckt", "weg", "Bitte JavaScript", "Senden", "Impressum", "var s"]) {
      expect(p.text, absent).not.toContain(absent);
    }
  });

  it("bevorzugt <main>/<article>, wenn dort genug Text steht; Überschrift im Artikel-Kopf bleibt", () => {
    const body = "Inhalt des Artikels. ".repeat(20);
    const p = htmlToPageText(`<body><div>Werbung und Seitenleiste</div><article><header><h1>Artikeltitel</h1></header><p>${body}</p></article></body>`);
    expect(p.text).toContain("Artikeltitel");
    expect(p.text).toContain("Inhalt des Artikels.");
    expect(p.text).not.toContain("Werbung");
    // Zu wenig im <main>: ganze Seite
    const q = htmlToPageText("<body><p>Viel Text außerhalb</p><main>kurz</main></body>");
    expect(q.text).toContain("Viel Text außerhalb");
  });

  it("og:-Angaben als Ersatz, kaputtes Markup, Steuerzeichen und NUL fliegen raus, Länge begrenzt", () => {
    const p = htmlToPageText('<meta property="og:title" content="OG Titel"><meta property="og:description" content="OG Text"><p>ohne Ende <b>fett<i>kursiv</p><p>weiter\u0000\u0007hier');
    expect(p.title).toBe("OG Titel");
    expect(p.description).toBe("OG Text");
    expect(p.text).toContain("ohne Ende fettkursiv");
    expect(p.text).toContain("weiterhier");
    expect(cleanText("a\u0000b​c d﻿e\tf\ng")).toBe("abcde\tf\ng");
    const long = capText("wort ".repeat(50_000), 1000);
    expect(long.truncated).toBe(true);
    expect(long.text.length).toBeLessThanOrEqual(1000);
    expect(long.text.endsWith("wort")).toBe(true);
  });

  it("Seite ohne lesbaren Text (nur JavaScript) ist nicht auswertbar", async () => {
    const res = await extractPage(Buffer.from('<html><head><script src="app.js"></script></head><body><div id="root"></div></body></html>'), "text/html", "utf-8");
    expect(res.ok).toBe(false);
  });
});

describe("Index-Dokument eines Links", () => {
  it("Seiteninhalt als eigener Abschnitt; Markdown aus fremdem Text kann keine Abschnitte vortäuschen", () => {
    const doc = bookmarkIndexDocument({
      title: "Mein Link",
      url: "https://example.org/x",
      description: "```\nnoch offen",
      contentTitle: "# Fremder Titel",
      contentDescription: null,
      contentText: "## Eingeschleust\nText der Seite mit Quastenflosser.\n~~~",
    });
    const chunks = chunkDocument({ format: "markdown", text: doc });
    const own = chunks.filter((c) => !c.heading);
    const page = chunks.filter((c) => c.heading?.[0] === PAGE_CONTENT_HEADING);
    expect(own.map((c) => c.content).join(" ")).toContain("Mein Link");
    expect(own.map((c) => c.content).join(" ")).not.toContain("Quastenflosser");
    expect(page.map((c) => c.content).join(" ")).toContain("Quastenflosser");
    expect(chunks.every((c) => !c.heading || c.heading.length === 1)).toBe(true);
    expect(neutralizeMarkdown("# a\n  ```js\n~~~\nb")).toBe(" a\n  js\n\nb");
    // Ohne abgerufenen Text: kein Abschnitt
    expect(bookmarkIndexDocument({ title: "T", url: "https://example.org/", description: "", contentTitle: null, contentDescription: null, contentText: null })).not.toContain(PAGE_CONTENT_HEADING);
  });
});
