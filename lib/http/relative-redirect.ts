/**
 * Weiterleitung mit RELATIVEM Ziel (`Location: /pfad`).
 *
 * `NextResponse.redirect` verlangt eine absolute Adresse. Sie aus der
 * Anfrage zu bilden (`req.nextUrl.origin`) ist hinter einem Reverse-Proxy
 * falsch: Mit dem eigenen Server (server.ts) kennt Next nur seine
 * Lauschadresse, die Weiterleitung zeigte dann auf `http://0.0.0.0:3000/…`
 * statt auf die öffentliche Adresse. Ein relatives Ziel löst der Browser
 * gegen die Adresse auf, die er selbst aufgerufen hat — das stimmt immer.
 */
import { NextResponse } from "next/server";

import { isSafeInternalPath } from "@/lib/auth/redirect";

function originOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}

/**
 * Öffentliche Herkunft der App für den Proxy (proxy.ts). Dort verlangt Next eine
 * absolute Adresse (ein relatives `Location` endet mit Fehler 500). Quelle
 * ist die eingestellte öffentliche Adresse (`AUTH_URL`, im Stack
 * `PUBLIC_URL`); ohne sie die vom Proxy weitergereichte bzw. aufgerufene
 * Host-Angabe — nie die Lauschadresse des Servers.
 */
export function publicOrigin(req: { headers: Headers; nextUrl: { origin: string } }): string {
  const configured = originOf(process.env.AUTH_URL);
  if (configured) return configured;
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").split(",")[0].trim();
  if (/^[a-z0-9.\-:[\]]+$/i.test(host)) {
    const proto = (req.headers.get("x-forwarded-proto") ?? "").split(",")[0].trim() === "https" ? "https" : "http";
    return `${proto}://${host}`;
  }
  return req.nextUrl.origin;
}

export function relativeRedirect(path: string, status: 303 | 307 = 307): NextResponse {
  // Nur interne Pfade — dieselbe Prüfung wie für Rücksprungziele nach der
  // Anmeldung (genau ein führender Schrägstrich, kein Backslash, keine
  // Steuerzeichen: Browser entfernen Tabs und Zeilenumbrüche, aus `/\t/host`
  // würde `//host`). Zweite Schutzschicht: Die Aufrufer übergeben feste oder
  // bereits geprüfte Pfade.
  const safe = isSafeInternalPath(path) ? path : "/";
  return new NextResponse(null, { status, headers: { Location: safe } });
}
