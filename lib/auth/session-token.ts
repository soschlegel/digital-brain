/**
 * Datenbank-Sitzungen ohne Next.js: Cookie-Namen, Sitzung anlegen (Dev-Login)
 * und Akteur aus einem Sitzungs-Cookie (für den WebSocket-Upgrade in
 * server.ts, der außerhalb von Next läuft).
 */
import { randomBytes } from "node:crypto";

import type { Actor } from "@/lib/access/types";
import { prisma } from "@/lib/prisma";

/** Wie Auth.js v5: mit https das Präfix __Secure-. */
export function sessionCookieName(secure: boolean): string {
  return secure ? "__Secure-authjs.session-token" : "authjs.session-token";
}

export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

export async function createDbSession(userId: string): Promise<{ token: string; expires: Date }> {
  const token = randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000);
  await prisma.session.create({ data: { sessionToken: token, userId, expires } });
  return { token, expires };
}

/** Liest das Sitzungs-Cookie aus einer Cookie-Kopfzeile (beide Namen). */
export function sessionTokenFromCookieHeader(header: string | undefined | null): string | null {
  if (!header) return null;
  const wanted = new Set([sessionCookieName(true), sessionCookieName(false)]);
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const name = part.slice(0, idx).trim();
    if (wanted.has(name)) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

/** Akteur aus einem Sitzungs-Token; null bei unbekannt, abgelaufen oder gesperrt. */
export async function actorFromSessionToken(token: string | null | undefined): Promise<Actor | null> {
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { sessionToken: token },
    select: { expires: true, user: { select: { id: true, role: true, status: true } } },
  });
  if (!session || session.expires.getTime() <= Date.now() || session.user.status === "BLOCKED") return null;
  return { kind: "session", userId: session.user.id, userRole: session.user.role };
}
