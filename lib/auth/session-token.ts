/**
 * Datenbank-Sitzungen ohne Next.js: Cookie-Namen, Sitzung anlegen (Dev-Login),
 * Zustand einer Sitzung inklusive MFA (`sessionStateFromToken`) und Akteur
 * aus einem Sitzungs-Cookie (für den WebSocket-Upgrade in server.ts, der
 * außerhalb von Next läuft).
 */
import { randomBytes } from "node:crypto";

import type { Actor } from "@/lib/access/types";
import { prisma } from "@/lib/prisma";

import { sessionGate, type SessionGate } from "./mfa-policy";
import { isMfaRequired } from "./mfa-settings";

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

/** Zustand einer gültigen Sitzung (auch einer halben, die den zweiten Faktor noch braucht). */
export type SessionState = {
  sessionId: string;
  /** Nur verwenden, wenn `gate` "ok" ist (dafür sorgen requireActor & Co.). */
  actor: Actor;
  email: string;
  /** Anzeigename (Konto-Menü), falls gesetzt. */
  name: string | null;
  gate: SessionGate;
};

/**
 * EINZIGE Stelle, die eine Web-Sitzung auswertet — Next über
 * lib/auth/session.ts, WebSocket über `actorFromSessionToken`. null bei
 * unbekannt, abgelaufen oder gesperrt.
 */
export async function sessionStateFromToken(token: string | null | undefined): Promise<SessionState | null> {
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { sessionToken: token },
    select: {
      id: true,
      expires: true,
      mfaVerifiedAt: true,
      user: { select: { id: true, email: true, name: true, role: true, status: true, totpEnabledAt: true } },
    },
  });
  if (!session || session.expires.getTime() <= Date.now() || session.user.status === "BLOCKED") return null;
  // Der Pflicht-Schalter zählt nur, solange keine MFA eingerichtet ist.
  const mfaRequired = session.user.totpEnabledAt ? false : await isMfaRequired();
  return {
    sessionId: session.id,
    actor: { kind: "session", userId: session.user.id, userRole: session.user.role },
    email: session.user.email,
    name: session.user.name,
    gate: sessionGate({ mfaVerifiedAt: session.mfaVerifiedAt, totpEnabledAt: session.user.totpEnabledAt, mfaRequired }),
  };
}

/**
 * Akteur aus einem Sitzungs-Token (WebSocket); null bei unbekannt,
 * abgelaufen, gesperrt oder solange der zweite Faktor fehlt.
 */
export async function actorFromSessionToken(token: string | null | undefined): Promise<Actor | null> {
  const state = await sessionStateFromToken(token);
  return state?.gate === "ok" ? state.actor : null;
}
