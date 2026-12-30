/**
 * Content-Security-Policy und weitere Sicherheits-Kopfzeilen der Seiten.
 *
 * Rein (kein next/*, keine Datenbank) und damit direkt testbar
 * (tests/misc/csp.test.ts). Angewendet in `proxy.ts`: je Anfrage eine
 * Nonce; die Richtlinie geht auf der Anfrage mit (Next.js liest daraus die
 * Nonce für seine eigenen Skripte) und auf der Antwort an den Browser.
 * API-Routen bekommen keine Seiten-Richtlinie — sie liefern JSON bzw.
 * Downloads, und die Auslieferungsrouten für Dateien setzen ihre eigene
 * (Sandbox; PDF mit `frame-ancestors 'self'`, siehe app/api/files/[fileId]/content/route.ts;
 * ausgeführtes HTML mit `HTML_PREVIEW_HEADERS` unten).
 *
 * Not-Schalter `CSP_MODE`: `enforce` (Standard), `report-only` (nur
 * Meldungen in der Browser-Konsole) oder `off`. Wirkt zur Laufzeit ohne
 * neues Image (Proxy in der Node-Laufzeit).
 *
 * Begründungen der Lockerungen (docs/komponenten/sicherheit.md):
 * - `style-src 'unsafe-inline'`: React gibt `style`-Attribute aus,
 *   Excalidraw und Mermaid setzen Stile zur Laufzeit. Keine Nonce in
 *   `style-src` (sie würde `'unsafe-inline'` dort wirkungslos machen).
 * - `script-src 'wasm-unsafe-eval'`: Excalidraw zerlegt beim Export
 *   Schriften mit WebAssembly (HarfBuzz, woff2). Erlaubt nur das Übersetzen
 *   von WebAssembly, kein `eval` von JavaScript.
 * - `worker-src 'self' blob:`: Excalidraw startet Worker (Schriften).
 * - `img-src https:`: Markdown-Notizen dürfen externe Bilder einbinden (das
 *   ging schon immer; Bilder führen keinen Code aus). `data:`/`blob:` für
 *   Mermaid-Vorschauen (SVG als Data-URL), QR-Code, Excalidraw-Bilder,
 *   Transfer-Vorschauen.
 * - `connect-src data: blob:`: Excalidraw lädt eingebettete Bilder per
 *   fetch aus Data-/Blob-URLs.
 * - `font-src data:`: Excalidraw bettet Schriften für Exporte als Data-URL ein.
 *
 * Bewusst NICHT erlaubt (die Funktionen laufen trotzdem, E2E geprüft):
 * - Excalidraw hängt an jede Schrift eine Ausweichadresse auf esm.sh an
 *   (nach der eigenen Route). Chromium meldet diese beim Anlegen der
 *   Schriften als CSP-Verstoß; die Anfragen verlassen den Browser nicht,
 *   die Schriften kommen aus /api/excalidraw-assets.
 * - `'unsafe-eval'`: Im Grafik-Editor prüfen zod v4 (`Function("")`) und
 *   die Emscripten-Bindung der Excalidraw-Schriftzerlegung, ob eval geht,
 *   und weichen sonst aus (Export funktioniert; ob Schriften dann
 *   unzerlegt eingebettet werden, ist nicht geprüft). Eine Freigabe nur
 *   für den Editor ginge nicht: Die CSP eines Dokuments gilt auch nach
 *   clientseitiger Navigation dorthin weiter — es bliebe nur „überall“.
 */

export type CspMode = "enforce" | "report-only" | "off";

/** Liest den Not-Schalter. Unbekannte Werte gelten als `enforce` (sicherer Fall). */
export function cspMode(value: string | undefined = process.env.CSP_MODE): CspMode {
  const v = (value ?? "").trim().toLowerCase();
  if (v === "report-only" || v === "off") return v;
  return "enforce";
}

/** Name der Kopfzeile für den Modus (null bei `off`). */
export function cspHeaderName(mode: CspMode): string | null {
  if (mode === "off") return null;
  return mode === "report-only" ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy";
}

/**
 * Ziele der OAuth-Anmeldung. Die Anmelde-Knöpfe sind Formulare mit Server
 * Action; ohne JavaScript bzw. vor der Hydration ist das ein echter
 * Formular-POST mit Weiterleitung zum Anbieter — Chromium prüft auch
 * Weiterleitungsziele gegen `form-action`.
 */
export const OAUTH_FORM_TARGETS = ["https://github.com", "https://accounts.google.com"] as const;

const HOST_RE = /^[a-z0-9.-]+(?::\d{1,5})?$|^\[[0-9a-f:.]+\](?::\d{1,5})?$/i;

/**
 * WebSocket-Quelle derselben Herkunft (`ws(s)://host`). CSP 3 lässt `'self'`
 * zwar auch ws/wss derselben Herkunft zu, ältere Safari-Versionen aber
 * nicht — deshalb ausdrücklich. Der Host kommt aus der Anfrage und wird
 * streng geprüft (keine Kopfzeilen-Einschleusung); sonst nur `'self'`.
 */
export function websocketSource(host: string | null | undefined, https: boolean): string | null {
  const h = (host ?? "").trim();
  if (!h || !HOST_RE.test(h)) return null;
  return `${https ? "wss" : "ws"}://${h.toLowerCase()}`;
}

export type PagePolicyOptions = {
  /** Nonce dieser Anfrage (base64). */
  nonce: string;
  /** Entwicklungsserver: eval für Fehlerhilfen und HMR. */
  dev?: boolean;
  /** Öffentliche Adresse ist https (AUTH_URL). */
  https?: boolean;
  /** Report-Only kennt `upgrade-insecure-requests` nicht. */
  reportOnly?: boolean;
  /** Host der Anfrage (für die WebSocket-Quelle). */
  host?: string | null;
  /** Verstöße an /api/csp-report melden (CSP_REPORT=log). */
  report?: boolean;
};

/** Verstöße melden und ins Server-Log schreiben (Fehlersuche, E2E). */
export function cspReportEnabled(value: string | undefined = process.env.CSP_REPORT): boolean {
  return (value ?? "").trim().toLowerCase() === "log";
}

/** Eine Zeile aus einem CSP-Bericht (`application/csp-report`), Felder gekürzt; null bei Unlesbarem. */
export function summarizeCspReport(body: string): string | null {
  let r: Record<string, unknown>;
  try {
    const parsed = JSON.parse(body) as { "csp-report"?: Record<string, unknown> };
    r = parsed["csp-report"] ?? (parsed as Record<string, unknown>);
  } catch {
    return null;
  }
  const field = (k: string) => String(r[k] ?? "").replace(/[\r\n]+/g, " ").slice(0, 200);
  const directive = field("effective-directive") || field("violated-directive");
  if (!directive) return null;
  const source = r["source-file"] ? ` (${field("source-file")}:${field("line-number")})` : "";
  return `${directive} blockiert ${field("blocked-uri") || "?"} auf ${field("document-uri")}${source}`;
}

export function pagePolicy({ nonce, dev = false, https = false, reportOnly = false, host, report = false }: PagePolicyOptions): string {
  const ws = websocketSource(host, https);
  const directives: Array<[string, string[]]> = [
    ["default-src", ["'self'"]],
    ["script-src", ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", "'wasm-unsafe-eval'", ...(dev ? ["'unsafe-eval'"] : [])]],
    ["style-src", ["'self'", "'unsafe-inline'"]],
    ["img-src", ["'self'", "data:", "blob:", "https:"]],
    ["font-src", ["'self'", "data:"]],
    ["connect-src", ["'self'", ...(ws ? [ws] : []), "data:", "blob:", ...(dev ? ["ws:", "wss:"] : [])]],
    ["media-src", ["'self'", "blob:"]],
    ["worker-src", ["'self'", "blob:"]],
    // HTML-Vorschau (HTML_PREVIEW_HEADERS). Nie lockern: Nur diese Direktive hindert
    // das HTML daran, seinen Rahmen auf eine fremde Adresse zu lenken und dabei
    // Daten mitzugeben — seine eigene Richtlinie regelt Navigation nicht.
    ["frame-src", ["'self'"]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'none'"]],
    ["form-action", ["'self'", ...OAUTH_FORM_TARGETS]],
    ["frame-ancestors", ["'none'"]],
    ["manifest-src", ["'self'"]],
  ];
  const parts = directives.map(([name, values]) => `${name} ${values.join(" ")}`);
  if (https && !dev && !reportOnly) parts.push("upgrade-insecure-requests");
  if (report) parts.push("report-uri /api/csp-report");
  return parts.join("; ");
}

/**
 * Kopfzeilen der HTML-Vorschau (docs/komponenten/sicherheit.md#html-vorschau) —
 * die einzige Stelle, an der hochgeladenes HTML als HTML ausgeliefert wird. Es
 * gilt immer als nicht vertrauenswürdig. Beide Endpunkte (angemeldet und
 * Teilen-Link) nutzen genau diese Werte.
 *
 * - `sandbox allow-scripts` steht zusätzlich zum Attribut des iframes hier, damit
 *   der Schutz auch gilt, wenn jemand die Adresse direkt öffnet: eigene,
 *   undurchsichtige Herkunft, also weder Cookies noch Speicher der App. Nie um
 *   `allow-same-origin` ergänzen, das höbe die Trennung auf.
 * - `default-src 'none'`: keine Anfragen (fetch, WebSocket, fremde Bilder,
 *   Schriften, Rahmen); erlaubt ist nur, was in der Datei selbst steckt.
 * - `X-Frame-Options` und `Referrer-Policy` stehen für diese Adressen auch in
 *   next.config.mjs: Dessen globale Werte (DENY, same-origin) gingen sonst vor.
 * - Unabhängig von CSP_MODE: Der Not-Schalter gilt nur für die Seiten der App.
 */
export const HTML_PREVIEW_POLICY =
  "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";

export const HTML_PREVIEW_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": HTML_PREVIEW_POLICY,
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "private, no-store",
  "X-Frame-Options": "SAMEORIGIN",
} as const;

/** Zufällige Nonce (128 Bit, base64) — Web-Crypto. */
export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

/** Ist die öffentliche Adresse https? */
export function isHttpsUrl(url: string | undefined = process.env.AUTH_URL): boolean {
  return typeof url === "string" && /^https:\/\//i.test(url.trim());
}

/**
 * HSTS nur, wenn die öffentliche Adresse https ist (sonst sperrte sich eine
 * reine http-Installation im LAN aus). Ein Jahr, ohne includeSubDomains
 * (andere Dienste unter derselben Domain sollen nicht mitgezogen werden).
 */
export function hstsHeader(https: boolean): string | null {
  return https ? "max-age=31536000" : null;
}

/**
 * Feste Kopfzeilen für Seiten (proxy.ts). Permissions-Policy
 * sperrt Geräte-APIs, die die App nie braucht; Zwischenablage und Vollbild
 * bleiben erlaubt (Transfer kopiert Texte). Das Mikrofon nur für die eigene
 * Herkunft (`self`, keine eingebetteten Fremdseiten): Diktieren in der
 * Schnelleingabe (Web Speech API, docs/komponenten/schnelleingang.md); der
 * Browser fragt trotzdem erst nach der Erlaubnis. Eine connect-src-Freigabe
 * braucht das nicht — mit seinem Erkennungsdienst spricht der Browser
 * selbst, nicht die Seite. COOP trennt das Fenster von
 * fremden Öffnern; die Anmeldung läuft über Weiterleitungen, nicht Popups.
 */
export const PERMISSIONS_POLICY =
  "camera=(), microphone=(self), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), magnetometer=(), gyroscope=(), accelerometer=()";
export const CROSS_ORIGIN_OPENER_POLICY = "same-origin";
