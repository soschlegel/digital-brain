import { NextResponse, type NextRequest } from "next/server";

import { REQUEST_PATH_HEADER, loginHref, requestTarget } from "@/lib/auth/redirect";
import { publicOrigin } from "@/lib/http/relative-redirect";

import {
  CROSS_ORIGIN_OPENER_POLICY,
  PERMISSIONS_POLICY,
  createNonce,
  cspHeaderName,
  cspReportEnabled,
  cspMode,
  hstsHeader,
  isHttpsUrl,
  pagePolicy,
} from "@/lib/csp";

/**
 * Für alle Seiten (nicht /api, nicht Build-Dateien):
 *
 * 1. Grobe Vorprüfung der Anmeldung: Seiten ohne Sitzungs-Cookie gehen
 *    direkt zur Anmeldung. Die verbindliche Prüfung (Sitzung in der
 *    Datenbank, Sperre, MFA, Rechte) machen Layout, Seiten und Actions über
 *    lib/auth/session.ts und lib/access. API-Routen antworten selbst mit 401;
 *    /git/ erreicht Next gar nicht.
 *    Die aufgerufene Adresse reist als interne Anfrage-Kopfzeile
 *    (REQUEST_PATH_HEADER) zu den Seiten: Ist das Cookie zwar da, aber
 *    ungültig (abgemeldet, gesperrt, abgelaufen) oder fehlt noch der zweite
 *    Faktor, leitet requirePageActor damit zur Anmeldung bzw. MFA samt Ziel
 *    um. Eine vom Client mitgeschickte Kopfzeile wird immer verworfen.
 * 2. Sicherheits-Kopfzeilen (lib/csp.ts): Content-Security-Policy mit Nonce
 *    je Anfrage — auf der Anfrage, damit Next.js die Nonce an seine eigenen
 *    Skripte hängt, und auf der Antwort —, dazu HSTS (nur bei https),
 *    Permissions-Policy und Cross-Origin-Opener-Policy.
 *
 * Proxy (bis Next.js 15 „Middleware“) läuft immer in der Node-Laufzeit,
 * deshalb wirkt der Not-Schalter CSP_MODE zur Laufzeit. Eine Angabe
 * `runtime` in `config` ist hier nicht erlaubt (der Build bricht sonst ab).
 */
const COOKIE_NAMES = ["authjs.session-token", "__Secure-authjs.session-token"];
/**
 * Seiten, die ohne Sitzung erreichbar sein müssen. PWA (docs/komponenten/
 * mobil-pwa.md): Manifest, Service Worker, Offline-Seite und Icons lädt der
 * Browser ohne Cookies bzw. auch nach dem Abmelden — keine Nutzerdaten.
 * Öffentliche Teilen-Links (docs/komponenten/teilen-links.md): genau die
 * Seite `/s/<token>` und die Einträge eines geteilten Topics
 * (`/s/<token>/eintrag/<art>/<id>`); ob der Link gilt und den Eintrag zeigt,
 * entscheiden die Seiten selbst (immer dieselbe 404). Die Unterpfade
 * `/s/<token>/datei/<id>`, `/s/<token>/vorschau/<id>` und `/s/<token>/zugang`
 * sowie `/s/vorschau/<ticket>` sind Route-Handler mit eigenen Kopfzeilen und
 * laufen am Proxy vorbei (matcher unten).
 */
const PUBLIC_PATHS = /^\/(?:login(?:\/|$)|datenschutz$|nutzungsbedingungen$|robots\.txt$|manifest\.webmanifest$|sw\.js$|offline\.html$|icons\/|s\/[A-Za-z0-9_-]{1,100}(?:\/eintrag\/(?:notiz|datei|link|grafik)\/[A-Za-z0-9_-]{1,100})?$)/;

function withSecurityHeaders(request: NextRequest, build: (headers: Headers) => NextResponse): NextResponse {
  const mode = cspMode();
  const header = cspHeaderName(mode);
  const https = isHttpsUrl();
  const requestHeaders = new Headers(request.headers);
  // Nie eine vom Client mitgeschickte Richtlinie übernehmen.
  requestHeaders.delete("content-security-policy");
  requestHeaders.delete("content-security-policy-report-only");
  requestHeaders.delete("x-nonce");
  // Nur der Proxy setzt die aufgerufene Adresse (nie der Client).
  requestHeaders.delete(REQUEST_PATH_HEADER);
  const target = requestTarget(request.nextUrl.pathname, request.nextUrl.search);
  if (target) requestHeaders.set(REQUEST_PATH_HEADER, target);
  let policy: string | null = null;
  if (header) {
    const nonce = createNonce();
    policy = pagePolicy({
      nonce,
      dev: process.env.NODE_ENV === "development",
      https,
      reportOnly: mode === "report-only",
      host: request.headers.get("x-forwarded-host")?.split(",")[0] ?? request.headers.get("host"),
      report: cspReportEnabled(),
    });
    requestHeaders.set(header, policy);
    requestHeaders.set("x-nonce", nonce);
  }
  const response = build(requestHeaders);
  if (header && policy) response.headers.set(header, policy);
  const hsts = hstsHeader(https);
  if (hsts) response.headers.set("Strict-Transport-Security", hsts);
  response.headers.set("Permissions-Policy", PERMISSIONS_POLICY);
  response.headers.set("Cross-Origin-Opener-Policy", CROSS_ORIGIN_OPENER_POLICY);
  return response;
}

export function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (!PUBLIC_PATHS.test(path) && !COOKIE_NAMES.some((n) => req.cookies.has(n))) {
    // Öffentliche Herkunft statt req.nextUrl.origin: Das ist hinter dem
    // Reverse-Proxy die Lauschadresse des Servers (0.0.0.0:3000). Relativ
    // geht hier nicht — der Proxy verlangt eine absolute Adresse.
    const url = new URL(loginHref(requestTarget(path, req.nextUrl.search)), publicOrigin(req));
    return withSecurityHeaders(req, () => NextResponse.redirect(url));
  }
  return withSecurityHeaders(req, (headers) => NextResponse.next({ request: { headers } }));
}

export const config = {
  matcher: [
    {
      // `s/<token>/datei/…`, `s/<token>/vorschau/…`, `s/vorschau/…` und `s/<token>/zugang`:
      // öffentliche Route-Handler der Teilen-Links mit eigener CSP (Sandbox) bzw. ohne
      // HTML — kein Seitenschutz.
      source: "/((?!api/|_next/static/|_next/image|favicon\\.ico|icon\\.svg|s/[^/]+/datei/|s/[^/]+/vorschau/|s/vorschau/|s/[^/]+/zugang$).*)",
      // Vorabladen über next/link liefert kein HTML — keine Nonce nötig.
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
