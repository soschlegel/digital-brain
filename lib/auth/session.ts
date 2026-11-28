/**
 * Verbindliche Sitzungsprüfung für Seiten, Server Actions und Route-Handler.
 *
 * Liest das Sitzungs-Cookie selbst und wertet es über
 * `sessionStateFromToken` aus (dieselbe Funktion nutzt der WebSocket) —
 * so gilt die MFA-Prüfung überall gleich. Eine halbe Sitzung (zweiter Faktor
 * fehlt oder MFA-Pflicht ohne Einrichtung) bekommt hier NIE einen Akteur:
 * Seiten leiten zur MFA-Seite um, Actions/Route-Handler werfen 401.
 * Nur die MFA-Seiten selbst nutzen `requirePendingSession`.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { canAdministrate } from "@/lib/access/rules";
import type { Actor } from "@/lib/access/types";
import { AccessDeniedError, UnauthenticatedError } from "@/lib/errors";

import type { SessionGate } from "./mfa-policy";
import { safeInternalPath, zielQuery } from "./redirect";
import { sessionCookieName, sessionStateFromToken, type SessionState } from "./session-token";

/** Zustand der aktuellen Sitzung (je Anfrage nur einmal aus der DB). */
export const getSessionState = cache(async (): Promise<SessionState | null> => {
  const jar = await cookies();
  const token = jar.get(sessionCookieName(true))?.value ?? jar.get(sessionCookieName(false))?.value;
  return sessionStateFromToken(token);
});

/**
 * Wohin eine Sitzung in diesem Zustand gehört; `target` (nur interne Pfade,
 * lib/auth/redirect.ts) reist durch die MFA-Seiten mit und ist bei
 * vollwertiger Sitzung das Ziel selbst.
 */
export function pathForGate(gate: SessionGate, target?: string | null): string {
  if (gate === "verify") return `/mfa${zielQuery(target)}`;
  if (gate === "setup") return `/mfa/einrichten${zielQuery(target)}`;
  return safeInternalPath(target);
}

/** Akteur einer vollwertigen Web-Sitzung oder null (gesperrt, abgemeldet, MFA offen). */
export async function getSessionActor(): Promise<Actor | null> {
  const state = await getSessionState();
  return state?.gate === "ok" ? state.actor : null;
}

/** Für Seiten: Akteur oder Weiterleitung zur Anmeldung bzw. zur MFA-Seite. */
export async function requirePageActor(): Promise<Actor> {
  const state = await getSessionState();
  if (!state) redirect("/login");
  if (state.gate !== "ok") redirect(pathForGate(state.gate));
  return state.actor;
}

/** Für Seiten der Verwaltung. */
export async function requireAdminPage(): Promise<Actor> {
  const actor = await requirePageActor();
  if (!canAdministrate(actor)) redirect("/");
  return actor;
}

/** Für Server Actions und Route-Handler: wirft statt umzuleiten. */
export async function requireActor(): Promise<Actor> {
  const state = await getSessionState();
  if (!state) throw new UnauthenticatedError();
  if (state.gate !== "ok") throw new UnauthenticatedError("Zweiter Faktor erforderlich.");
  return state.actor;
}

export async function requireAdmin(): Promise<Actor> {
  const actor = await requireActor();
  if (!canAdministrate(actor)) throw new AccessDeniedError();
  return actor;
}

/**
 * Nur für die MFA-Abfrage und die Pflicht-Einrichtung: angemeldete Sitzung
 * in einem der erlaubten Zustände, sonst Fehler. Aufrufer verwenden daraus
 * nur Sitzungs- und Nutzer-Id für die MFA-Dienste (lib/auth/mfa.ts), nie den
 * Akteur für Fachfunktionen.
 */
export async function requirePendingSession(allowed: SessionGate[]): Promise<SessionState> {
  const state = await getSessionState();
  if (!state) throw new UnauthenticatedError();
  if (!allowed.includes(state.gate)) throw new AccessDeniedError("In diesem Zustand nicht möglich.");
  return state;
}
