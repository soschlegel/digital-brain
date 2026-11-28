/**
 * Rücksprungziel nach Anmeldung und MFA — nur relative, interne Adressen
 * (Schutz vor offenen Weiterleitungen). Rein, ohne Abhängigkeiten.
 *
 * Erlaubt: Pfad, der mit GENAU einem `/` beginnt, samt Query/Anker.
 * Abgelehnt: `//host`, `/\host`, jeder Backslash, Schemata (`https:`,
 * `javascript:` …), Steuerzeichen und Leerraum (Browser entfernen z. B. Tabs
 * und machen aus `/\t/host` ein `//host`), überlange Werte — und alles, was
 * aufgelöst auf eine andere Herkunft zeigen würde.
 */
export const DEFAULT_AFTER_LOGIN = "/";

const MAX_LENGTH = 2000;
const PROBE_ORIGIN = "http://ziel.invalid";

/** Steuerzeichen und Leerraum (auch Unicode) — nie in einem Ziel nötig. */
function hasControlOrSpace(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c <= 0x20 || (c >= 0x7f && c <= 0xa0) || c === 0x1680 || (c >= 0x2000 && c <= 0x200f)) return true;
    if (c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0x3000 || c === 0xfeff) return true;
  }
  return false;
}

export function isSafeInternalPath(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_LENGTH) return false;
  if (value[0] !== "/" || value[1] === "/" || value[1] === "\\") return false;
  if (value.includes("\\")) return false;
  if (hasControlOrSpace(value)) return false;
  try {
    const u = new URL(value, PROBE_ORIGIN);
    return u.origin === PROBE_ORIGIN;
  } catch {
    return false;
  }
}

/** Geprüftes Ziel oder `fallback` (Standard: die Übersicht). */
export function safeInternalPath(value: unknown, fallback: string = DEFAULT_AFTER_LOGIN): string {
  return isSafeInternalPath(value) ? value : fallback;
}

/**
 * Ziel als Query-Anhang für MFA-Seiten (`?ziel=…`), leer beim Standardziel —
 * so bleiben die Adressen ohne Rücksprung kurz (`/mfa`).
 */
export function zielQuery(target: string | null | undefined): string {
  const t = safeInternalPath(target);
  return t === DEFAULT_AFTER_LOGIN ? "" : `?ziel=${encodeURIComponent(t)}`;
}

/**
 * Weiche nach einer Anmeldung (`app/login/weiter`): entscheidet erst NACH der
 * Anmeldung anhand der Sitzung, ob noch die MFA-Abfrage bzw. -Einrichtung
 * kommt — das Ziel reist dabei als `?ziel=` mit.
 */
export function afterLoginHref(target: string | null | undefined): string {
  return `/login/weiter${zielQuery(target)}`;
}

/**
 * Interne Anfrage-Kopfzeile mit der aufgerufenen Seite (Pfad + Query).
 * `middleware.ts` setzt sie für jede Seitenanfrage neu (eine vom Client
 * mitgeschickte wird immer entfernt), `requirePageActor` nimmt sie beim
 * Umleiten zur Anmeldung bzw. MFA als Ziel — Seiten kennen ihre Adresse
 * serverseitig sonst nicht. Gelesen wird sie nur über `safeInternalPath`.
 */
export const REQUEST_PATH_HEADER = "x-digitalbrain-path";

/**
 * Ziel aus einer Seitenadresse: Pfad + Query ohne den internen Parameter
 * `_rsc` (Client-Navigation von Next.js). null, wenn es kein sicheres
 * internes Ziel ist.
 */
export function requestTarget(pathname: string, search: string): string | null {
  let query = search.startsWith("?") ? search.slice(1) : search;
  if (/(?:^|&)_rsc=/.test(query)) {
    const params = new URLSearchParams(query);
    params.delete("_rsc");
    query = params.toString();
  }
  const target = query ? `${pathname}?${query}` : pathname;
  return isSafeInternalPath(target) ? target : null;
}

/** Anmeldeseite mit Rücksprungziel (`/login?callbackUrl=…`), ohne Ziel bei der Übersicht. */
export function loginHref(target: string | null | undefined): string {
  const t = safeInternalPath(target);
  return t === DEFAULT_AFTER_LOGIN ? "/login" : `/login?callbackUrl=${encodeURIComponent(t)}`;
}
