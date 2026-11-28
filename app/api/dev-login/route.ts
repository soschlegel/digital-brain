/**
 * Dev-Login: Anmeldung nur mit E-Mail, ohne Passwort — ausschließlich
 * lokal und in den E2E-Tests (lib/auth/dev-login.ts). Legt eine echte
 * Datenbank-Sitzung an wie Auth.js nach einer OAuth-Anmeldung; es gelten
 * dieselben Einladungsregeln (decideSignIn).
 */
import { NextResponse, type NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { decideSignIn, devLoginAllowed, normalizeEmail } from "@/lib/auth";
import { afterLoginHref, safeInternalPath } from "@/lib/auth/redirect";
import { createDbSession, sessionCookieName } from "@/lib/auth/session-token";
import { clientIpFromRequest } from "@/lib/client-ip";
import { relativeRedirect } from "@/lib/http/relative-redirect";
import { prisma } from "@/lib/prisma";
import { rateLimitResponse } from "@/lib/rate-limit";
import { seenCookieName } from "@/lib/release-notes";
import { latestReleaseId } from "@/lib/release-notes-data";

export const dynamic = "force-dynamic";

function back(_req: NextRequest, path: string) {
  return relativeRedirect(path, 303);
}

export async function POST(req: NextRequest) {
  if (!devLoginAllowed()) return new NextResponse("Nicht verfügbar.", { status: 404 });
  if ((req.headers.get("sec-fetch-site") ?? "") === "cross-site") return new NextResponse("Verboten.", { status: 403 });
  const limited = rateLimitResponse("devLogin", clientIpFromRequest(req));
  if (limited) return limited;

  const form = await req.formData();
  const email = normalizeEmail(String(form.get("email") ?? ""));
  const known = email ? await prisma.user.findUnique({ where: { email } }) : null;
  const decision = decideSignIn({ email, emailVerified: true, known });
  if (!decision.ok || !known) return back(req, "/login?error=AccessDenied");

  await prisma.user.update({ where: { id: known.id }, data: { status: "ACTIVE", lastLoginAt: new Date() } });
  const { token, expires } = await createDbSession(known.id);
  await audit({ actor: { kind: "session", userId: known.id, userRole: known.role }, action: "auth.devlogin", entityType: "User", entityId: known.id });

  // Wie nach OAuth über die Weiche (MFA-Abfrage mit Rücksprungziel).
  const res = back(req, afterLoginHref(safeInternalPath(form.get("callbackUrl"))));
  const secure = (process.env.AUTH_URL ?? "").startsWith("https://");
  res.cookies.set(sessionCookieName(secure), token, { httpOnly: true, sameSite: "lax", path: "/", secure, expires });
  // Der Hinweis „Was ist neu?“ soll weder die Entwicklung noch die E2E-Tests
  // stören: Der Dev-Login gilt das neueste Release als gesehen (nur hier —
  // echte Anmeldungen bekommen den Hinweis).
  const latest = latestReleaseId();
  if (latest) res.cookies.set(seenCookieName(known.id), latest, { sameSite: "lax", path: "/", secure, maxAge: 31536000 });
  return res;
}
