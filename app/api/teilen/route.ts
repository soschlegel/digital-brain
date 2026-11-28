/**
 * Teilen-Ziel der installierten App (Web Share Target, app/manifest.ts):
 * Das Betriebssystem schickt Titel/Text/Link und Dateien als
 * `multipart/form-data`-POST hierher.
 *
 * Sicherheit (docs/komponenten/mobil-pwa.md):
 * - Der POST kommt vom Betriebssystem, nicht aus einem eigenen Formular —
 *   die übliche Herkunftsprüfung (Origin) passt nicht. Ein fremdes Formular
 *   könnte denselben POST senden. Deshalb wird hier NICHTS endgültig
 *   gespeichert: Das Geteilte landet kurzlebig in einer an Nutzer UND
 *   Sitzung gebundenen Zwischenablage (lib/share/staging.ts); übernommen
 *   wird erst nach Bestätigung auf /teilen/<id> über eine normale, geschützte
 *   Server Action. (Zusätzlich schickt der Browser das SameSite=Lax-Cookie bei
 *   einem fremden POST gar nicht mit.)
 * - Nur mit vollwertiger Sitzung (inkl. MFA); sonst wird der Rumpf gar nicht
 *   gelesen, und die Seite sagt nach der Anmeldung, dass das Geteilte
 *   verloren ist.
 * - Größen werden beim Lesen des Datenstroms erzwungen (Abbruch).
 *
 * Antwort ist immer eine Weiterleitung (303) auf eine Seite — der Aufruf
 * ist eine Navigation, kein fetch.
 */
import { getSessionState, pathForGate } from "@/lib/auth/session";
import { isAppError } from "@/lib/errors";
import { checkRate } from "@/lib/rate-limit";
import { MultipartLimitError, multipartBoundary } from "@/lib/share/multipart";
import { shareLimits, stageShare } from "@/lib/share/staging";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Ungelesenen Rest des Rumpfs verwirft Node nach der Antwort selbst, damit
 * der Absender die Weiterleitung sieht (sonst nur „Verbindung
 * zurückgesetzt“). Bei sehr großem oder unbekanntem Rest lieber die
 * Verbindung schließen — dann zählt der Schutz mehr als die Meldung.
 */
const MAX_DISCARD_BYTES = 32 * 1024 * 1024;

function seeOther(location: string, unread: Request | null = null): Response {
  const headers: Record<string, string> = { Location: location, "Cache-Control": "no-store" };
  if (unread) {
    const declared = Number(unread.headers.get("content-length"));
    if (!Number.isFinite(declared) || declared > shareLimits().maxTotalBytes + MAX_DISCARD_BYTES) headers.Connection = "close";
  }
  return new Response(null, { status: 303, headers });
}

const status = (s: string, unread: Request | null = null) => seeOther(`/teilen?status=${s}`, unread);

export async function POST(req: Request) {
  const state = await getSessionState();
  if (!state) return seeOther(`/login?callbackUrl=${encodeURIComponent("/teilen?status=abgemeldet")}`, req);
  if (state.gate !== "ok") return seeOther(pathForGate(state.gate, "/teilen?status=abgemeldet"), req);
  if (!checkRate("upload", state.actor.userId).ok) return status("zu-oft", req);

  const boundary = multipartBoundary(req.headers.get("content-type"));
  if (!boundary || !req.body) return status("ungueltig", req);
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > shareLimits().maxTotalBytes) return status("zu-gross", req);

  try {
    const id = await stageShare({ userId: state.actor.userId, sessionId: state.sessionId }, req.body, boundary);
    return id ? seeOther(`/teilen/${id}`) : status("leer");
  } catch (err) {
    if (err instanceof MultipartLimitError) return status("zu-gross", req);
    if (isAppError(err)) return status("ungueltig");
    console.error("[teilen]", err);
    return status("fehler");
  }
}
