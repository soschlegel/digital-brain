/**
 * POST /s/<token>/zugang — Passwort eines öffentlichen Links prüfen
 * (Formular der Seite /s/<token>, ohne JavaScript).
 *
 * Richtig: kurzlebiges, signiertes Zugangs-Cookie NUR für diesen Link
 * (HttpOnly, SameSite=Lax, Secure bei https, Pfad /s/<token>), dann zurück
 * zur Seite. Falsch, unbekannter oder ungültiger Link: dieselbe Antwort
 * („?hinweis=falsch“) nach gleich teurer Rechnung — die Antwort verrät
 * nicht, ob es den Link gibt. Fehlversuche zählen je Link (über den Hash des
 * Tokens, also auch für unbekannte) und je Absender — gezählt vor der
 * Prüfung, ein Erfolg gibt seine Zählung zurück; über der Grenze
 * „?hinweis=warten“, ohne das Passwort überhaupt zu prüfen. Nie über
 * Query-Parameter, nie ins Log.
 */
import { clientIpFromRequest } from "@/lib/client-ip";
import { isHttpsUrl } from "@/lib/csp";
import { checkRate, rateExceeded, releaseRate } from "@/lib/rate-limit";
import { findValidShare } from "@/lib/shares/public";
import {
  burnSharePasswordTime,
  hashShareToken,
  isShareToken,
  SHARE_ACCESS_COOKIE,
  SHARE_ACCESS_TTL_MS,
  SHARE_PASSWORD_MAX,
  signShareAccess,
  verifySharePassword,
} from "@/lib/shares/token";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" };

function back(token: string, hint?: "falsch" | "warten", cookie?: string): Response {
  // Relativ: hinter dem Reverse-Proxy löst der Browser gegen seine eigene Adresse auf.
  const path = isShareToken(token) ? `/s/${token}` : "/s/ungueltig";
  const headers = new Headers({ ...NO_STORE, Location: hint ? `${path}?hinweis=${hint}` : path });
  if (cookie) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}

function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  // Wegen `Referrer-Policy: no-referrer` schickt der Browser beim Absenden
  // `Origin: null` — dann entscheidet Sec-Fetch-Site (setzt der Browser selbst).
  if (origin === "null") return req.headers.get("sec-fetch-site") === "same-origin";
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return Boolean(host) && new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!sameOrigin(req)) return new Response("Anfrage von fremder Herkunft abgelehnt.", { status: 403, headers: NO_STORE });
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > 8192) return back(token, "falsch");

  let password = "";
  try {
    const value = (await req.formData()).get("password");
    password = typeof value === "string" ? value.slice(0, SHARE_PASSWORD_MAX) : "";
  } catch {
    return back(token, "falsch");
  }

  const ip = clientIpFromRequest(req);
  const linkKey = isShareToken(token) ? hashShareToken(token) : "ungueltig";
  // Erst zählen, dann prüfen: Zählen und Grenzprüfung geschehen ohne await
  // dazwischen, also kommen auch gleichzeitige Anfragen nicht über die Grenze
  // (früher zählte erst der Fehlschlag nach scrypt — ein Schwall paralleler
  // Versuche lief komplett durch). Ein Erfolg gibt seine Zählung zurück, damit
  // weiterhin nur Fehlversuche die Grenze aufbrauchen.
  if (rateExceeded("sharePasswordLink", linkKey) || rateExceeded("sharePasswordClient", ip)) return back(token, "warten");
  checkRate("sharePasswordLink", linkKey);
  checkRate("sharePasswordClient", ip);
  const refund = () => {
    releaseRate("sharePasswordLink", linkKey);
    releaseRate("sharePasswordClient", ip);
  };

  const share = isShareToken(token) ? await findValidShare(token) : null;
  // Ohne Passwort ist die Seite ohnehin offen — nichts zu tun.
  if (share && !share.passwordHash) {
    await burnSharePasswordTime(password);
    refund();
    return back(token);
  }
  const ok = share?.passwordHash ? await verifySharePassword(password, share.passwordHash) : (await burnSharePasswordTime(password), false);
  if (!share?.passwordHash || !ok) return back(token, "falsch");
  refund();
  const value = signShareAccess(share.id, share.passwordHash);
  const cookie = [
    `${SHARE_ACCESS_COOKIE}=${value}`,
    `Path=/s/${token}`,
    `Max-Age=${Math.floor(SHARE_ACCESS_TTL_MS / 1000)}`,
    "HttpOnly",
    "SameSite=Lax",
    ...(isHttpsUrl() ? ["Secure"] : []),
  ].join("; ");
  return back(token, undefined, cookie);
}
