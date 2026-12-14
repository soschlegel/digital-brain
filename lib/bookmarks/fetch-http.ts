/**
 * Abruf einer Zielseite mit SSRF-Schutz (im Worker). Derselbe Kern lädt als
 * `safeDownload` auch Dateien beliebigen Typs für MCP (`url` bei
 * `upload_file`/`replace_file`, im Server-Prozess) — dort nur `https:` und
 * als Datenstrom mit eigenem Größen- und Zeitlimit.
 *
 * Jede Adresse — die gespeicherte und JEDES Weiterleitungsziel — wird vor
 * der Verbindung geprüft (`checkTarget`):
 *  - nur `http:`/`https:`, keine Zugangsdaten in der Adresse,
 *  - nur der Standard-Port des Schemas (80 bzw. 443) — kein Ansprechen
 *    interner Dienste über Sonderports,
 *  - keine offensichtlich internen Namen (localhost, *.local, *.internal,
 *    *.home.arpa, Namen ohne Punkt),
 *  - der Host wird aufgelöst; JEDE Adresse muss öffentlich sein
 *    (`isPublicAddress` aus dem Git-Spiegel: privat, Loopback, Link-Local
 *    samt Cloud-Metadaten 169.254.169.254, CGNAT, Multicast, reserviert,
 *    auch als IPv4-in-IPv6, NAT64 und 6to4).
 * Die Verbindung nutzt genau die geprüften Adressen (eigener `lookup` am
 * Request, kein zweites DNS) — ein Rebinding zwischen Prüfung und Verbindung
 * greift nicht. Weiterleitungen folgt der Abruf von Hand (höchstens
 * `maxRedirects`), jedes Ziel wird neu geprüft.
 *
 * Grenzen: Gesamtzeit (alle Weiterleitungen zusammen), Größe der
 * ENTPACKTEN Antwort (Abbruch beim Lesen, auch gegen gzip-Bomben), nur
 * erlaubte Inhaltstypen. Keine Cookies, kein Referer, kein JavaScript, keine
 * Unterressourcen. Neutraler User-Agent ohne Instanz- oder Personenbezug.
 *
 * Ausnahme NUR für Tests: `BOOKMARK_FETCH_TEST_ORIGIN=http://127.0.0.1:<port>`
 * gibt genau diesen einen Ursprung frei — wirksam nur mit einer Datenbank,
 * deren Name auf `_e2e`/`_test` endet (wie `GIT_MIRROR_ALLOW_LOCAL`).
 */
import { lookup as dnsLookup } from "node:dns/promises";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { Readable } from "node:stream";
import zlib from "node:zlib";

import { isTestDatabase } from "@/lib/auth/dev-login";
import { isPublicAddress, type LookupFn } from "@/lib/git/mirror-url";

export const FETCH_TIMEOUT_MS = 15_000;
export const FETCH_MAX_BYTES = 3 * 1024 * 1024;
export const FETCH_MAX_REDIRECTS = 5;
export const FETCH_USER_AGENT = "Mozilla/5.0 (compatible; DigitalBrain-Linkabruf/1.0)";

/** Erlaubte Inhaltstypen (MIME ohne Parameter). */
export const FETCH_CONTENT_TYPES = ["text/html", "application/xhtml+xml", "text/plain", "application/pdf"] as const;
export type FetchContentType = (typeof FETCH_CONTENT_TYPES)[number];

/**
 * Ergebnisarten eines gescheiterten Abrufs:
 *  - `blocked`: Adresse nicht erlaubt (intern, Port, Zugangsdaten) — nie wiederholen,
 *  - `unsupported`: Antwort nicht auswertbar (Typ, Größe) — nie wiederholen,
 *  - `failed`: Fehler der Gegenseite oder des Netzes; `transient` = ein
 *    späterer Versuch kann gelingen (Zeitlimit, 5xx, 429, DNS, Verbindung).
 */
export class PageFetchError extends Error {
  constructor(
    readonly kind: "blocked" | "unsupported" | "failed",
    message: string,
    readonly transient = false,
    /** HTTP-Status der Gegenseite, falls die Antwort daran scheiterte. */
    readonly status?: number,
  ) {
    super(message);
    this.name = "PageFetchError";
  }
}

export type SafeFetchOptions = {
  /** DNS-Auflösung ersetzen (Tests, Rebinding-Szenarien). */
  lookup?: LookupFn;
  /** Zusätzlich erlaubte Ursprünge (nur Loopback-IP mit Port, Tests). */
  allowOrigins?: readonly string[];
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  signal?: AbortSignal;
};

export type SafeFetchResult = {
  /** Adresse nach allen Weiterleitungen (ohne Fragment). */
  finalUrl: string;
  status: number;
  contentType: FetchContentType;
  /** `charset` aus dem Content-Type, klein, falls angegeben. */
  charset: string | null;
  /** Entpackter Inhalt, höchstens `maxBytes`. */
  body: Buffer;
  redirects: number;
};

/** Test-Ursprung aus der Umgebung — nur mit Test-Datenbank und nur 127.0.0.1 mit Port. */
export function testAllowedOrigins(env: Record<string, string | undefined> = process.env): string[] {
  const raw = env.BOOKMARK_FETCH_TEST_ORIGIN?.trim();
  if (!raw || !isTestDatabase(env.DATABASE_URL)) return [];
  try {
    const u = new URL(raw);
    if (u.protocol === "http:" && u.hostname === "127.0.0.1" && u.port) return [u.origin];
  } catch {
    // ungültig = keine Ausnahme
  }
  return [];
}

function bareHost(hostname: string): string {
  return hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
}

const INTERNAL_NAME = /^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.intranet|.*\.lan|.*\.home\.arpa|.*\.in-addr\.arpa|.*\.ip6\.arpa)\.?$/i;

type CheckedTarget = { url: URL; addresses: Array<{ address: string; family: number }> };

const defaultLookup: LookupFn = (host) => dnsLookup(host, { all: true, verbatim: true });

/**
 * Prüft eine Zieladresse und löst sie auf. Wirft `PageFetchError`
 * (`blocked` bei verbotener Adresse, `failed` bei DNS-Fehlern).
 */
export async function checkTarget(raw: string | URL, opts: Pick<SafeFetchOptions, "lookup" | "allowOrigins"> = {}): Promise<CheckedTarget> {
  let url: URL;
  try {
    url = new URL(String(raw));
  } catch {
    throw new PageFetchError("blocked", "Adresse ist ungültig.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new PageFetchError("blocked", "Nur http:// und https:// werden abgerufen.");
  if (url.username || url.password) throw new PageFetchError("blocked", "Adressen mit Zugangsdaten werden nicht abgerufen.");
  url.hash = "";
  const host = bareHost(url.hostname);
  if (!host) throw new PageFetchError("blocked", "Adresse ohne Host.");

  // Test-Ausnahme: genau ein Loopback-Ursprung (IP-Literal), keine Auflösung.
  if (opts.allowOrigins?.includes(url.origin) && isIP(host)) {
    return { url, addresses: [{ address: host, family: isIP(host) }] };
  }

  // Der WHATWG-Parser entfernt Standard-Ports; steht einer da, ist es ein anderer.
  if (url.port) throw new PageFetchError("blocked", `Nur der Standard-Port wird abgerufen (nicht ${url.port}).`);
  return { url, addresses: await resolvePublicHost(host, opts.lookup) };
}

/**
 * Löst einen Host auf und verlangt, dass JEDE Adresse öffentlich ist — die
 * gemeinsame SSRF-Prüfung für alles, was der Server an eine von Nutzern
 * genannte Adresse schickt (Link-Abruf, IMAP-Posteingang in lib/mail). Wirft
 * `PageFetchError` (`blocked` bei interner Adresse/internem Namen, `failed`
 * bei DNS-Fehlern). Die Aufrufer verbinden danach nur mit genau diesen
 * Adressen (kein zweites DNS, kein Rebinding).
 */
export async function resolvePublicHost(rawHost: string, lookup?: LookupFn): Promise<Array<{ address: string; family: number }>> {
  const host = bareHost(rawHost);
  if (!host) throw new PageFetchError("blocked", "Adresse ohne Host.");
  if (isIP(host)) {
    if (!isPublicAddress(host)) throw new PageFetchError("blocked", "Interne Adressen werden nicht abgerufen.");
    return [{ address: host, family: isIP(host) }];
  }
  if (INTERNAL_NAME.test(host) || !host.replace(/\.$/, "").includes(".")) {
    throw new PageFetchError("blocked", "Interne Adressen werden nicht abgerufen.");
  }
  let addrs: Array<{ address: string; family: number }>;
  try {
    addrs = await (lookup ?? defaultLookup)(host);
  } catch {
    throw new PageFetchError("failed", `Host ${host} lässt sich nicht auflösen.`, true);
  }
  if (addrs.length === 0) throw new PageFetchError("failed", `Host ${host} lässt sich nicht auflösen.`, true);
  // ALLE Adressen prüfen: Sonst könnte der Host neben einer öffentlichen
  // auch eine interne Adresse liefern, die beim Verbinden gewählt wird.
  for (const a of addrs) {
    if (!isPublicAddress(a.address)) throw new PageFetchError("blocked", "Der Host zeigt auf eine interne Adresse — nicht abgerufen.");
  }
  const seen = new Set<string>();
  return addrs.filter((a) => (seen.has(a.address) ? false : (seen.add(a.address), true))).map((a) => ({ address: a.address, family: isIP(a.address) }));
}

/** `lookup` für den Request: liefert nur die geprüften Adressen (kein zweites DNS). */
function pinnedLookup(addresses: ReadonlyArray<{ address: string; family: number }>): LookupFunction {
  return (_hostname, options, callback) => {
    const wanted = options.family === 4 || options.family === 6 ? addresses.filter((a) => a.family === options.family) : addresses;
    const list = wanted.length ? wanted : addresses;
    if (options.all) callback(null, list.map((a) => ({ address: a.address, family: a.family })));
    else callback(null, list[0].address, list[0].family);
  };
}

const REDIRECT = new Set([301, 302, 303, 307, 308]);

type RequestSpec = { method: "GET" | "POST"; body?: string; headers?: Record<string, string> };

function requestOnce(target: CheckedTarget, signal: AbortSignal, spec: RequestSpec = { method: "GET" }): Promise<IncomingMessage> {
  const { url, addresses } = target;
  const mod = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = mod.request(
      {
        protocol: url.protocol,
        hostname: bareHost(url.hostname),
        port: url.port || (url.protocol === "https:" ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: spec.method,
        // Eigene Verbindung je Abruf: kein Wiederverwenden von Sockets über Ziele hinweg.
        agent: false,
        lookup: pinnedLookup(addresses),
        signal,
        headers: {
          "User-Agent": FETCH_USER_AGENT,
          Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,application/pdf;q=0.8",
          "Accept-Language": "de,en;q=0.8",
          "Accept-Encoding": "gzip, deflate, br",
          ...spec.headers,
          ...(spec.body !== undefined ? { "Content-Length": String(Buffer.byteLength(spec.body)) } : {}),
        },
      },
      resolve,
    );
    req.on("error", reject);
    req.end(spec.body);
  });
}

function parseContentType(header: string | undefined): { mime: string; charset: string | null } {
  const [mimePart, ...params] = (header ?? "").split(";");
  const mime = mimePart.trim().toLowerCase();
  let charset: string | null = null;
  for (const p of params) {
    const m = /^\s*charset\s*=\s*"?([^";\s]+)"?/i.exec(p);
    if (m) charset = m[1].toLowerCase();
  }
  return { mime, charset };
}

function decoderFor(encoding: string | undefined): zlib.Gunzip | zlib.Inflate | zlib.BrotliDecompress | null | "unknown" {
  const enc = (encoding ?? "").trim().toLowerCase();
  if (!enc || enc === "identity") return null;
  if (enc === "gzip" || enc === "x-gzip") return zlib.createGunzip();
  if (enc === "deflate") return zlib.createInflate();
  if (enc === "br") return zlib.createBrotliDecompress();
  return "unknown";
}

/** Liest die (entpackte) Antwort, bricht beim Überschreiten von `maxBytes` ab. */
async function readLimited(res: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const declared = Number(res.headers["content-length"]);
  if (Number.isFinite(declared) && declared > maxBytes) {
    res.destroy();
    throw new PageFetchError("unsupported", `Seite ist größer als ${Math.round(maxBytes / 1024 / 1024)} MB.`);
  }
  const decoder = decoderFor(res.headers["content-encoding"]);
  if (decoder === "unknown") {
    res.destroy();
    throw new PageFetchError("unsupported", "Unbekannte Kodierung der Antwort.");
  }
  let stream: Readable = res;
  if (decoder) {
    res.on("error", (err) => decoder.destroy(err));
    stream = res.pipe(decoder);
  }
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for await (const chunk of stream) {
      const buf = chunk as Buffer;
      total += buf.length;
      if (total > maxBytes) throw new PageFetchError("unsupported", `Seite ist größer als ${Math.round(maxBytes / 1024 / 1024)} MB.`);
      chunks.push(buf);
    }
  } catch (err) {
    res.destroy();
    if (decoder) decoder.destroy();
    if (err instanceof PageFetchError) throw err;
    if (decoder && err instanceof Error && "code" in err && String(err.code).startsWith("Z_")) {
      throw new PageFetchError("failed", "Antwort ließ sich nicht entpacken.");
    }
    throw err;
  }
  return Buffer.concat(chunks);
}

function statusError(status: number): PageFetchError {
  if (status === 429 || status === 408 || status === 425 || status >= 500) return new PageFetchError("failed", `Die Seite antwortete mit Status ${status}.`, true, status);
  if (status === 401 || status === 403) return new PageFetchError("failed", `Die Seite verlangt eine Anmeldung oder verweigert den Abruf (Status ${status}).`, false, status);
  if (status === 404 || status === 410) return new PageFetchError("failed", `Die Seite gibt es nicht (mehr) (Status ${status}).`, false, status);
  return new PageFetchError("failed", `Die Seite antwortete mit Status ${status}.`, false, status);
}

function networkError(err: unknown, timedOut: boolean): PageFetchError {
  if (err instanceof PageFetchError) return err;
  if (timedOut) return new PageFetchError("failed", "Zeitlimit überschritten.", true);
  const code = err && typeof err === "object" && "code" in err ? String((err as { code: unknown }).code) : "";
  if (code === "ABORT_ERR" || (err instanceof Error && err.name === "AbortError")) return new PageFetchError("failed", "Abruf abgebrochen.", true);
  if (code.startsWith("ERR_TLS") || /CERT|SSL|TLS/i.test(code)) return new PageFetchError("failed", "TLS-Zertifikat der Seite ist ungültig.");
  if (code === "ECONNREFUSED") return new PageFetchError("failed", "Verbindung abgelehnt.", true);
  if (code === "ECONNRESET" || code === "EPIPE") return new PageFetchError("failed", "Verbindung abgebrochen.", true);
  if (code === "EHOSTUNREACH" || code === "ENETUNREACH") return new PageFetchError("failed", "Host nicht erreichbar.", true);
  if (code === "HPE_HEADER_OVERFLOW") return new PageFetchError("unsupported", "Antwort mit zu großen Kopfzeilen.");
  if (code.startsWith("HPE_")) return new PageFetchError("failed", "Ungültige HTTP-Antwort.");
  return new PageFetchError("failed", "Abruf fehlgeschlagen.", true);
}

/**
 * Ruft eine Seite ab (GET), folgt Weiterleitungen einzeln und geprüft.
 * Wirft `PageFetchError`; Abbruch über `signal` ergibt `failed`/transient.
 */
export async function safeFetch(rawUrl: string, opts: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const r = await safeRequest(rawUrl, { ...opts, contentTypes: FETCH_CONTENT_TYPES });
  return { ...r, contentType: r.contentType as FetchContentType };
}

export type SafeRequestOptions = SafeFetchOptions & {
  /** POST nur ohne Weiterleitung (eine Weiterleitung ist dann ein Fehler). */
  method?: "GET" | "POST";
  body?: string;
  /** Ersetzt bzw. ergänzt die Standard-Kopfzeilen (z. B. Accept, Content-Type). */
  headers?: Record<string, string>;
  /** Erlaubte Inhaltstypen (MIME ohne Parameter). */
  contentTypes: readonly string[];
  /**
   * Nur diese Hosts (klein, exakt) — gilt für die Adresse und JEDES
   * Weiterleitungsziel; zusätzlich zur SSRF-Prüfung, nicht statt ihr.
   * Test-Ursprünge aus `allowOrigins` sind ausgenommen.
   */
  allowHosts?: readonly string[];
};

export type SafeRequestResult = Omit<SafeFetchResult, "contentType"> & { contentType: string };
/**
 * Wie `safeFetch`, aber mit wählbarer Methode, Kopfzeilen, Inhaltstypen und
 * Host-Liste — für Abrufe bei genau einem bekannten Dienst (YouTube-Untertitel,
 * ./youtube-fetch.ts). Dieselben Grenzen und dieselbe SSRF-Prüfung.
 */
export async function safeRequest(rawUrl: string, opts: SafeRequestOptions): Promise<SafeRequestResult> {
  const maxBytes = opts.maxBytes ?? FETCH_MAX_BYTES;
  const timer = startTimeout(opts.timeoutMs ?? FETCH_TIMEOUT_MS, opts.signal);
  try {
    const opened = await openSafeResponse(rawUrl, opts, timer.signal);
    const { res } = opened;
    const { mime, charset } = parseContentType(res.headers["content-type"]);
    if (!opts.contentTypes.includes(mime)) {
      res.destroy();
      throw new PageFetchError("unsupported", mime ? `Inhaltstyp ${mime.slice(0, 80)} wird nicht ausgewertet.` : "Die Seite nennt keinen Inhaltstyp.");
    }
    const body = await readLimited(res, maxBytes);
    return { finalUrl: opened.finalUrl, status: opened.status, contentType: mime, charset, body, redirects: opened.redirects };
  } catch (err) {
    throw networkError(err, timer.timedOut());
  } finally {
    timer.clear();
  }
}

/** Gesamtzeit eines Abrufs: eigener Abbruch plus optional der des Aufrufers. */
function startTimeout(timeoutMs: number, outer?: AbortSignal): { signal: AbortSignal; timedOut: () => boolean; clear: () => void } {
  const timeout = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    timeout.abort();
  }, timeoutMs);
  return {
    signal: outer ? AbortSignal.any([outer, timeout.signal]) : timeout.signal,
    timedOut: () => timedOut,
    clear: () => clearTimeout(timer),
  };
}

type OpenOptions = Pick<SafeRequestOptions, "lookup" | "allowOrigins" | "maxRedirects" | "method" | "body" | "headers" | "allowHosts"> & {
  /** Nur `https:` — auch für jedes Weiterleitungsziel (Test-Ursprünge ausgenommen). */
  httpsOnly?: boolean;
};

/**
 * Gemeinsamer Kern: prüft die Adresse, verbindet nur mit den geprüften
 * Adressen, folgt Weiterleitungen einzeln (jede neu geprüft) und liefert die
 * erste Antwort mit Status 2xx — den Körper liest der Aufrufer.
 */
async function openSafeResponse(
  rawUrl: string,
  opts: OpenOptions,
  signal: AbortSignal,
): Promise<{ res: IncomingMessage; finalUrl: string; status: number; redirects: number }> {
  const method = opts.method ?? "GET";
  const maxRedirects = opts.maxRedirects ?? FETCH_MAX_REDIRECTS;
  let current: string | URL = rawUrl;
  for (let redirects = 0; ; redirects++) {
    let parsed: URL | null = null;
    try {
      parsed = new URL(String(current));
    } catch {
      // checkTarget meldet die ungültige Adresse
    }
    const testOrigin = Boolean(parsed && opts.allowOrigins?.includes(parsed.origin));
    if (opts.allowHosts && parsed && !testOrigin && !opts.allowHosts.includes(bareHost(parsed.hostname).toLowerCase())) {
      throw new PageFetchError("blocked", `Abruf bei ${bareHost(parsed.hostname).slice(0, 100)} ist hier nicht vorgesehen.`);
    }
    if (opts.httpsOnly && parsed && !testOrigin && parsed.protocol !== "https:") {
      throw new PageFetchError("blocked", redirects > 0 ? "Weiterleitung auf eine Adresse ohne https:// — nicht abgerufen." : "Nur https:// wird abgerufen.");
    }
    const target = await checkTarget(current, opts);
    signal.throwIfAborted();
    const res = await requestOnce(target, signal, { method, body: opts.body, headers: opts.headers });
    const status = res.statusCode ?? 0;
    if (REDIRECT.has(status)) {
      res.resume();
      res.destroy();
      const location = res.headers.location;
      if (!location) throw new PageFetchError("failed", `Weiterleitung (Status ${status}) ohne Ziel.`);
      if (method !== "GET") throw new PageFetchError("failed", `Unerwartete Weiterleitung (Status ${status}).`, false, status);
      if (redirects >= maxRedirects) throw new PageFetchError("failed", `Zu viele Weiterleitungen (mehr als ${maxRedirects}).`);
      try {
        current = new URL(location, target.url);
      } catch {
        throw new PageFetchError("failed", "Weiterleitung auf eine ungültige Adresse.");
      }
      continue;
    }
    if (status < 200 || status >= 300) {
      res.resume();
      res.destroy();
      throw statusError(status);
    }
    return { res, finalUrl: target.url.toString(), status, redirects };
  }
}

export type SafeDownloadOptions = Pick<SafeFetchOptions, "lookup" | "allowOrigins" | "maxRedirects" | "signal"> & {
  /** Gesamtzeit für Verbindung, Weiterleitungen UND das Lesen des Körpers. */
  timeoutMs: number;
  /** Höchstgröße des (entpackten) Körpers; darüber bricht der Datenstrom ab. */
  maxBytes: number;
};

export type SafeDownload = {
  /** Adresse nach allen Weiterleitungen (ohne Fragment). */
  finalUrl: string;
  redirects: number;
  /** Content-Type der Gegenseite (nur als Hinweis — maßgeblich ist der Dateiname). */
  contentType: string | null;
  /** Angekündigte Größe, falls genannt. */
  declaredBytes: number | null;
  /**
   * Der Körper als Datenstrom mit hartem Größen- und Zeitlimit. Fehler kommen
   * als `PageFetchError`. Wer ihn nicht ausliest, muss ihn `destroy()`en
   * (gibt Verbindung und Zeitgeber frei).
   */
  stream: Readable;
};

/**
 * Lädt eine Datei beliebigen Typs von einer öffentlichen `https://`-Adresse
 * als Datenstrom — für MCP `upload_file`/`replace_file` mit `url`
 * (lib/content/url-upload.ts). Dieselbe SSRF-Prüfung wie der Link-Abruf
 * (jede Adresse, jede Weiterleitung, festgenagelte Verbindung, keine
 * Cookies, keine Zugangsdaten in der Adresse), zusätzlich nur `https:`.
 * Kein Puffern im Speicher: Der Aufrufer streamt in die Ablage.
 */
export async function safeDownload(rawUrl: string, opts: SafeDownloadOptions): Promise<SafeDownload> {
  const timer = startTimeout(opts.timeoutMs, opts.signal);
  let opened: Awaited<ReturnType<typeof openSafeResponse>>;
  try {
    opened = await openSafeResponse(
      rawUrl,
      {
        ...opts,
        httpsOnly: true,
        // Ohne Kompression: Die Datei soll so ankommen, wie sie liegt; packt die
        // Gegenseite trotzdem, zählt das Entpackte ins Limit.
        headers: { Accept: "*/*", "Accept-Encoding": "identity" },
      },
      timer.signal,
    );
  } catch (err) {
    timer.clear();
    throw networkError(err, timer.timedOut());
  }
  const { res } = opened;
  const declared = Number(res.headers["content-length"]);
  const tooLarge = () => new PageFetchError("unsupported", `Datei ist größer als ${formatLimit(opts.maxBytes)}.`);
  if (Number.isFinite(declared) && declared > opts.maxBytes) {
    res.destroy();
    timer.clear();
    throw tooLarge();
  }
  const found = decoderFor(res.headers["content-encoding"]);
  if (found === "unknown") {
    res.destroy();
    timer.clear();
    throw new PageFetchError("unsupported", "Unbekannte Kodierung der Antwort.");
  }
  const decoder = found;
  let source: Readable = res;
  if (decoder) {
    res.on("error", (err) => decoder.destroy(err));
    source = res.pipe(decoder);
  }
  async function* limited(): AsyncGenerator<Buffer> {
    let total = 0;
    try {
      for await (const chunk of source) {
        const buf = chunk as Buffer;
        total += buf.length;
        if (total > opts.maxBytes) throw tooLarge();
        yield buf;
      }
    } catch (err) {
      if (decoder && err instanceof Error && "code" in err && String(err.code).startsWith("Z_")) {
        throw new PageFetchError("failed", "Antwort ließ sich nicht entpacken.");
      }
      throw networkError(err, timer.timedOut());
    } finally {
      // Läuft auch, wenn der Leser vorzeitig aufhört (destroy): Verbindung zu, Zeitgeber weg.
      res.destroy();
      if (decoder) decoder.destroy();
      timer.clear();
    }
  }
  const { mime } = parseContentType(res.headers["content-type"]);
  return {
    finalUrl: opened.finalUrl,
    redirects: opened.redirects,
    contentType: mime || null,
    declaredBytes: Number.isFinite(declared) ? declared : null,
    stream: Readable.from(limited(), { objectMode: false }),
  };
}

function formatLimit(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${Math.round(bytes / 1024 / 1024)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
