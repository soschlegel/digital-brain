/**
 * Eine Push-Mitteilung an EIN Abo schicken (Web Push, RFC 8030/8291/8292).
 *
 * Verschlüsselung (aes128gcm) und VAPID-Signatur übernimmt die Bibliothek
 * `web-push` (`generateRequestDetails`; sie nutzt http_ece, die
 * Referenzumsetzung des RFC-Autors). Den Versand machen wir selbst mit
 * `fetch`, damit die Regeln dieser App gelten:
 *  - Ziel nur aus der Liste bekannter Push-Dienste (`checkPushEndpoint`),
 *  - keine Weiterleitungen (`redirect: "manual"` → Fehler),
 *  - Zeitlimit, keine Proxy-Variablen, keine Cookies.
 *
 * 404/410 vom Push-Dienst heißen „Abo gibt es nicht mehr“ — der Aufrufer
 * löscht es dann.
 */
import { generateRequestDetails } from "web-push";

import { checkPushEndpoint, testPushOrigins } from "./hosts";
import type { VapidKeys } from "./vapid";

export const PUSH_TIMEOUT_MS = 10_000;
/** Höchstens so lange hält der Push-Dienst eine Mitteilung für ein ausgeschaltetes Gerät (Sekunden). */
export const PUSH_TTL_SECONDS = 12 * 3600;
/** Push-Dienste nehmen höchstens 4096 Byte an; Klartext bleibt deutlich darunter. */
export const PUSH_PAYLOAD_MAX = 3000;

export type PushTarget = { endpoint: string; p256dh: string; auth: string };

export type PushResult =
  | { kind: "ok"; status: number }
  /** Abo abgelaufen oder abbestellt (404/410) — löschen. */
  | { kind: "gone"; status: number }
  /** Adresse nicht erlaubt — nie gesendet, Abo löschen. */
  | { kind: "blocked"; reason: string }
  | { kind: "failed"; status?: number; reason: string; transient: boolean };

export type SendOptions = {
  vapid: VapidKeys;
  subject: string;
  /** Zusätzlich erlaubte Ursprünge (Tests); Standard aus PUSH_TEST_ORIGIN. */
  allowOrigins?: readonly string[];
  timeoutMs?: number;
  /** Bündelungs-Kennung beim Push-Dienst: eine neue Mitteilung ersetzt eine noch nicht zugestellte gleiche. */
  topic?: string;
  urgency?: "low" | "normal" | "high";
  fetchImpl?: typeof fetch;
};

export async function sendPush(target: PushTarget, payload: string, opts: SendOptions): Promise<PushResult> {
  const endpoint = checkPushEndpoint(target.endpoint, { allowOrigins: opts.allowOrigins ?? testPushOrigins() });
  if (!endpoint) return { kind: "blocked", reason: "Adresse des Push-Dienstes nicht erlaubt." };
  if (Buffer.byteLength(payload, "utf8") > PUSH_PAYLOAD_MAX) return { kind: "failed", reason: "Mitteilung zu groß.", transient: false };

  let details;
  try {
    details = generateRequestDetails({ endpoint, keys: { p256dh: target.p256dh, auth: target.auth } }, payload, {
      vapidDetails: { subject: opts.subject, publicKey: opts.vapid.publicKey, privateKey: opts.vapid.privateKey },
      TTL: PUSH_TTL_SECONDS,
      urgency: opts.urgency ?? "normal",
      contentEncoding: "aes128gcm",
      ...(opts.topic ? { topic: opts.topic } : {}),
    });
  } catch (err) {
    // Kaputte Schlüssel des Abos: nie zustellbar.
    return { kind: "blocked", reason: `Abo ungültig: ${err instanceof Error ? err.message.slice(0, 120) : "unbekannt"}` };
  }

  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(details.headers)) headers[k] = String(v);
  const doFetch = opts.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await doFetch(endpoint, {
      method: "POST",
      headers,
      body: details.body ? new Uint8Array(details.body) : undefined,
      redirect: "manual",
      credentials: "omit",
      signal: AbortSignal.timeout(opts.timeoutMs ?? PUSH_TIMEOUT_MS),
    });
  } catch (err) {
    const timeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    return { kind: "failed", reason: timeout ? "Zeitüberschreitung beim Push-Dienst." : "Push-Dienst nicht erreichbar.", transient: true };
  }
  // Rumpf nicht auswerten (fremder Inhalt), nur verwerfen.
  void res.body?.cancel().catch(() => undefined);
  if (res.status >= 200 && res.status < 300) return { kind: "ok", status: res.status };
  if (res.status === 404 || res.status === 410) return { kind: "gone", status: res.status };
  if (res.status >= 300 && res.status < 400) return { kind: "failed", status: res.status, reason: "Weiterleitung abgelehnt.", transient: false };
  const transient = res.status === 429 || res.status >= 500;
  return { kind: "failed", status: res.status, reason: `HTTP ${res.status}`, transient };
}
