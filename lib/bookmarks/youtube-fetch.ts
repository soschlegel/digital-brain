/**
 * Vorhandene Untertitel eines YouTube-Videos abrufen (nur Server). Kein
 * Download der Mediendatei, keine Tonspur, kein API-Schlüssel, keine
 * Cookies, keine Anmeldung.
 *
 * Weg (Stand Dezember 2026, Vorbild: yt-dlp und youtube-transcript-api):
 *  1. `POST https://www.youtube.com/youtubei/v1/player` mit dem Kontext des
 *     Clients „ANDROID_VR“ — liefert Abspielbarkeit und die Liste der
 *     Untertitelspuren samt Abrufadresse. Der Web-Client taugt nicht mehr:
 *     Seine Spur-Adressen verlangen seit 2025 ein „PO-Token“ (`exp=xpe`) und
 *     liefern ohne es eine leere Antwort; die Watch-Seite landet in der EU
 *     zudem oft auf der Zustimmungsseite (consent.youtube.com).
 *  2. `GET` der gewählten Spur (`/api/timedtext`, `fmt=json3`).
 *
 * Grenzen ehrlich: Das ist keine offizielle Schnittstelle. YouTube ändert
 * Clients und Versionen, sperrt Rechenzentrums-Adressen („Sign in to confirm
 * you're not a bot“) und kann jederzeit ein Token verlangen. Jeder solche
 * Fall endet als „abgelehnt“ mit Meldung, nie mit einem Absturz; die
 * Client-Angaben unten sind dann nachzuziehen.
 *
 * Netz nur über `safeRequest` (./fetch-http.ts): SSRF-Prüfung, DNS-Pinning,
 * Zeit- und Größenlimit, dazu eine Host-Liste NUR mit `www.youtube.com`
 * (auch für Weiterleitungen — eine Umleitung zur Zustimmungs- oder
 * Anmeldeseite bricht ab).
 *
 * Test-Ausnahme: `YOUTUBE_TEST_ORIGIN=http://127.0.0.1:<port>` ersetzt den
 * Ursprung — nur mit Test-Datenbank (wie `BOOKMARK_FETCH_TEST_ORIGIN`).
 */
import { isTestDatabase } from "@/lib/auth/dev-login";
import type { TranscriptSegment } from "@/lib/transcription/format";

import { PageFetchError, safeRequest } from "./fetch-http";
import { captionTrackUrl, parsePlayerResponse, parseTimedText, type CaptionTrack } from "./youtube-captions";
import { chooseTrack, type CaptionTrackInfo } from "./youtube";

export const YOUTUBE_ORIGIN = "https://www.youtube.com";
export const YOUTUBE_HOSTS = ["www.youtube.com"] as const;

export const YOUTUBE_TIMEOUT_MS = 15_000;
const PLAYER_MAX_BYTES = 3 * 1024 * 1024;
const CAPTIONS_MAX_BYTES = 8 * 1024 * 1024;

/**
 * Client-Angaben für den Player-Endpunkt (aus yt-dlp, `android_vr`; laut
 * dessen PO-Token-Übersicht ohne Token für Player und Untertitel). Bei
 * Ablehnungen zuerst hier nachziehen.
 */
export const YOUTUBE_CLIENT = {
  clientName: "ANDROID_VR",
  clientNameId: "28",
  clientVersion: "1.65.10",
  deviceMake: "Oculus",
  deviceModel: "Quest 3",
  androidSdkVersion: 32,
  osName: "Android",
  osVersion: "12L",
  userAgent: "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
} as const;

export type YoutubeErrorCode = "NO_CAPTIONS" | "REJECTED" | "UNAVAILABLE" | "TRACK_MISSING" | "FAILED";

/** Feste Meldungen für die Oberfläche (der Grund steht ggf. dahinter). */
export const YOUTUBE_ERROR_TEXT: Record<YoutubeErrorCode, string> = {
  NO_CAPTIONS: "Dieses Video hat keine Untertitel.",
  REJECTED: "YouTube hat den Abruf abgelehnt – später erneut versuchen.",
  UNAVAILABLE: "Das Video ist bei YouTube nicht abrufbar.",
  TRACK_MISSING: "Die gewählte Sprache gibt es bei diesem Video nicht (mehr).",
  FAILED: "YouTube war nicht erreichbar – später erneut versuchen.",
};

export type CaptionFetchResult =
  | { ok: true; track: CaptionTrackInfo; tracks: CaptionTrackInfo[]; segments: TranscriptSegment[] }
  | { ok: false; code: YoutubeErrorCode; message: string; tracks: CaptionTrackInfo[] | null };

/** Eine HTTP-Anfrage; wirft `PageFetchError` (mit `status`, falls die Antwort scheiterte). */
export type YoutubeHttp = (req: { url: string; method: "GET" | "POST"; body?: string; headers: Record<string, string>; maxBytes: number }) => Promise<{ contentType: string; body: string }>;

/** Test-Ursprung aus der Umgebung — nur mit Test-Datenbank und nur 127.0.0.1 mit Port. */
export function youtubeTestOrigin(env: Record<string, string | undefined> = process.env): string | null {
  const raw = env.YOUTUBE_TEST_ORIGIN?.trim();
  if (!raw || !isTestDatabase(env.DATABASE_URL)) return null;
  try {
    const u = new URL(raw);
    if (u.protocol === "http:" && u.hostname === "127.0.0.1" && u.port) return u.origin;
  } catch {
    // ungültig = keine Ausnahme
  }
  return null;
}

const CONTENT_TYPES = ["application/json", "text/xml", "application/xml", "text/plain"];

/** Standard-Abruf über `safeRequest`. */
export function defaultYoutubeHttp(testOrigin: string | null = youtubeTestOrigin()): YoutubeHttp {
  return async (req) => {
    const r = await safeRequest(req.url, {
      method: req.method,
      body: req.body,
      headers: req.headers,
      contentTypes: CONTENT_TYPES,
      allowHosts: YOUTUBE_HOSTS,
      allowOrigins: testOrigin ? [testOrigin] : [],
      timeoutMs: YOUTUBE_TIMEOUT_MS,
      maxBytes: req.maxBytes,
      // Der Player-Endpunkt leitet nicht weiter; Untertitel höchstens einmal.
      maxRedirects: 1,
    });
    return { contentType: r.contentType, body: r.body.toString("utf8") };
  };
}

function failure(code: YoutubeErrorCode, detail: string | null, tracks: CaptionTrackInfo[] | null = null): CaptionFetchResult {
  return { ok: false, code, message: detail ? `${YOUTUBE_ERROR_TEXT[code]} (${detail})` : YOUTUBE_ERROR_TEXT[code], tracks };
}

/** Netz- und Statusfehler → Fehlerart. */
function fromFetchError(err: unknown, tracks: CaptionTrackInfo[] | null): CaptionFetchResult {
  if (err instanceof PageFetchError) {
    const s = err.status;
    if (s === 429 || s === 403 || s === 401) return failure("REJECTED", `Status ${s}`, tracks);
    if (s === 404 || s === 410) return failure("UNAVAILABLE", `Status ${s}`, tracks);
    // Weiterleitung zu einem fremden Host (Zustimmung, Anmeldung) oder eine HTML-Seite statt Daten.
    if (err.kind === "blocked" || err.kind === "unsupported") return failure("REJECTED", err.message, tracks);
    return failure("FAILED", err.message, tracks);
  }
  return failure("FAILED", null, tracks);
}

const strip = (t: CaptionTrack): CaptionTrackInfo => ({ id: t.id, language: t.language, name: t.name, kind: t.kind });

/**
 * Holt Spurliste und Untertitel. `trackId` = gewünschte Spur (Kennung aus
 * einem früheren Abruf), sonst die Vorgabe aus `chooseTrack`.
 */
export async function fetchYoutubeCaptions(videoId: string, opts: { trackId?: string | null; http?: YoutubeHttp; origin?: string } = {}): Promise<CaptionFetchResult> {
  const testOrigin = opts.http ? null : youtubeTestOrigin();
  const origin = opts.origin ?? testOrigin ?? YOUTUBE_ORIGIN;
  const http = opts.http ?? defaultYoutubeHttp(testOrigin);
  const c = YOUTUBE_CLIENT;

  let player: unknown;
  try {
    const res = await http({
      url: `${origin}/youtubei/v1/player?prettyPrint=false`,
      method: "POST",
      maxBytes: PLAYER_MAX_BYTES,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": c.userAgent,
        "X-YouTube-Client-Name": c.clientNameId,
        "X-YouTube-Client-Version": c.clientVersion,
        Origin: YOUTUBE_ORIGIN,
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: c.clientName,
            clientVersion: c.clientVersion,
            deviceMake: c.deviceMake,
            deviceModel: c.deviceModel,
            androidSdkVersion: c.androidSdkVersion,
            osName: c.osName,
            osVersion: c.osVersion,
            hl: "de",
            gl: "DE",
          },
        },
        videoId,
        contentCheckOk: true,
        racyCheckOk: true,
      }),
    });
    player = JSON.parse(res.body);
  } catch (err) {
    if (err instanceof SyntaxError) return failure("REJECTED", "Antwort war kein JSON");
    return fromFetchError(err, null);
  }

  const outcome = parsePlayerResponse(player, videoId);
  if (outcome.status === "no-captions") return failure("NO_CAPTIONS", null, []);
  if (outcome.status === "unavailable") return failure("UNAVAILABLE", outcome.reason);
  if (outcome.status === "rejected") return failure("REJECTED", outcome.reason);

  const tracks = outcome.tracks.map(strip);
  const chosen = chooseTrack(outcome.tracks, opts.trackId ?? null);
  if (!chosen) return failure(opts.trackId ? "TRACK_MISSING" : "NO_CAPTIONS", null, tracks);
  const url = captionTrackUrl(chosen.baseUrl, [origin]);
  if (!url) return failure("REJECTED", "unerwartete Adresse der Untertitelspur", tracks);

  let body: string;
  try {
    const res = await http({ url, method: "GET", maxBytes: CAPTIONS_MAX_BYTES, headers: { Accept: "application/json, text/xml;q=0.9", "User-Agent": c.userAgent } });
    body = res.body;
  } catch (err) {
    return fromFetchError(err, tracks);
  }
  const segments = parseTimedText(body);
  // Leere Antwort mit Status 200: so lehnt YouTube Spuren ab, die ein Token verlangen.
  if (segments === null) return failure("REJECTED", body.trim() ? "unbekanntes Format der Untertitel" : "leere Antwort", tracks);
  if (segments.length === 0) return failure("NO_CAPTIONS", "die Spur ist leer", tracks);
  return { ok: true, track: strip(chosen), tracks, segments };
}
