/**
 * Welche Push-Dienste der Server ansprechen darf.
 *
 * Die Adresse eines Push-Abos (`endpoint`) kommt aus dem Browser — also von
 * außen. Ohne Prüfung könnte jede angemeldete Person den Server dazu bringen,
 * POST-Anfragen an beliebige Adressen zu schicken (SSRF, etwa ins interne
 * Netz). Deshalb gilt: nur `https`, Standard-Port, keine Zugangsdaten und
 * nur Hosts der bekannten Push-Dienste der Browser.
 *
 * Liste (Stand 11/2026; Quellen: github.com/pushpad/known-push-services,
 * developer.apple.com „Sending web push notifications in web apps and
 * browsers“ — erlaubt *.push.apple.com, Mozilla autopush-Doku):
 *  - Chrome, Edge (Android), Samsung Internet, Opera: `fcm.googleapis.com`
 *    (Firebase Cloud Messaging; das alte `android.googleapis.com` ist
 *    abgeschaltet und bewusst nicht dabei),
 *  - Firefox: `updates.push.services.mozilla.com` u. a. → `*.push.services.mozilla.com`
 *    sowie `push.services.mozilla.com`,
 *  - Edge (Windows): Windows Push Notification Services → `*.notify.windows.com`,
 *  - Safari (macOS, iOS/iPadOS ab 16.4 als Home-Bildschirm-App): `web.push.apple.com` → `*.push.apple.com`.
 *
 * Ausnahme NUR für Tests: `PUSH_TEST_ORIGIN=http://127.0.0.1:<port>` gibt
 * genau diesen Ursprung frei (Schein-Push-Dienst) — wirksam nur mit einer
 * Datenbank, deren Name auf `_e2e`/`_test` endet (wie
 * `BOOKMARK_FETCH_TEST_ORIGIN`).
 */
import { isTestDatabase } from "@/lib/auth/dev-login";

/** Genau diese Hosts. */
export const PUSH_HOSTS_EXACT = ["fcm.googleapis.com", "push.services.mozilla.com"] as const;
/** Diese Hosts samt aller Unterdomänen (nur Unterdomänen, nicht die Domäne selbst). */
export const PUSH_HOST_SUFFIXES = [".push.services.mozilla.com", ".notify.windows.com", ".push.apple.com"] as const;

export const PUSH_ENDPOINT_MAX = 1000;

/** Test-Ursprung aus der Umgebung — nur mit Test-Datenbank und nur 127.0.0.1 mit Port. */
export function testPushOrigins(env: Record<string, string | undefined> = process.env): string[] {
  const raw = env.PUSH_TEST_ORIGIN?.trim();
  if (!raw || !isTestDatabase(env.DATABASE_URL)) return [];
  try {
    const u = new URL(raw);
    if (u.protocol === "http:" && u.hostname === "127.0.0.1" && u.port) return [u.origin];
  } catch {
    // ungültig = keine Ausnahme
  }
  return [];
}

export function isKnownPushHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, "");
  if ((PUSH_HOSTS_EXACT as readonly string[]).includes(h)) return true;
  return PUSH_HOST_SUFFIXES.some((s) => h.endsWith(s) && h.length > s.length && /^[a-z0-9.-]+$/.test(h));
}

/**
 * Prüft die Adresse eines Push-Abos. Liefert die normalisierte Adresse oder
 * null, wenn sie nicht erlaubt ist.
 */
export function checkPushEndpoint(raw: string, opts: { allowOrigins?: readonly string[] } = {}): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > PUSH_ENDPOINT_MAX) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.username || u.password || u.hash) return null;
  if (opts.allowOrigins?.includes(u.origin)) return u.href;
  if (u.protocol !== "https:" || u.port !== "") return null;
  return isKnownPushHost(u.hostname) ? u.href : null;
}
