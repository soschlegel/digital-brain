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
import { readBodyLimited } from "@/lib/http/body";
import { assertPublicFormOrigin } from "@/lib/http/origin";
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

const FORM_MAX_BYTES = 8192;

const NO_STORE = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" };

function back(token: string, hint?: "falsch" | "warten", cookie?: string): Response {
  // Relativ: hinter dem Reverse-Proxy löst der Browser gegen seine eigene Adresse auf.
  const path = isShareToken(token) ? `/s/${token}` : "/s/ungueltig";
  const headers = new Headers({ ...NO_STORE, Location: hint ? `${path}?hinweis=${hint}` : path });
  if (cookie) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  try {
    assertPublicFormOrigin(req);
  } catch (err) {
    // Klartext statt JSON: Der Aufruf ist eine Navigation, kein fetch.
    return new Response((err as Error).message, { status: 403, headers: NO_STORE });
  }

  let password = "";
  try {
    // Ohne Anmeldung erreichbar: erst begrenzt lesen, dann das Formular zerlegen.
    const body = await readBodyLimited(req, FORM_MAX_BYTES);
    const form = await new Response(new Uint8Array(body), { headers: { "Content-Type": req.headers.get("content-type") ?? "" } }).formData();
    const value = form.get("password");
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
