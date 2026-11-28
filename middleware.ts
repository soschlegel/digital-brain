import { NextResponse, type NextRequest } from "next/server";

/**
 * Grobe Vorprüfung: Seiten ohne Sitzungs-Cookie gehen direkt zur Anmeldung.
 * Die verbindliche Prüfung (Sitzung in der Datenbank, Sperre, Rechte)
 * machen Layout, Seiten und Actions über lib/auth/session.ts und lib/access.
 * API-Routen antworten selbst mit 401; /git/ erreicht Next gar nicht.
 */
const COOKIE_NAMES = ["authjs.session-token", "__Secure-authjs.session-token"];

export function middleware(req: NextRequest) {
  if (COOKIE_NAMES.some((n) => req.cookies.has(n))) return NextResponse.next();
  const url = new URL("/login", req.nextUrl.origin);
  const path = req.nextUrl.pathname + req.nextUrl.search;
  if (path !== "/") url.searchParams.set("callbackUrl", path);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api/|login|_next/|favicon\\.ico|icon\\.svg|robots\\.txt).*)"],
};
