/**
 * Antworten von YouTube lesen — rein (tests/misc/youtube.test.ts). Alles
 * hier kommt von außen und wird mit zod geprüft; Unbrauchbares ergibt einen
 * Fehlerzustand bzw. null, nie eine Ausnahme.
 *
 * - Player-Antwort (`/youtubei/v1/player`): Abspielbarkeit und Liste der
 *   Untertitelspuren (`captions.playerCaptionsTracklistRenderer.captionTracks`).
 * - Untertitel einer Spur (`/api/timedtext`): JSON (`fmt=json3`), sonst XML
 *   im Format 3 (`<p t= d=>`) oder im alten Format (`<text start= dur=>`).
 */
import { z } from "zod";

import { normalizeSegments } from "@/lib/transcription/parse";
import type { TranscriptSegment } from "@/lib/transcription/format";

import type { CaptionTrackInfo } from "./youtube";

/** Höchstens so viele Spuren werden angeboten (Schutz vor Unsinn). */
export const MAX_TRACKS = 100;

export type CaptionTrack = CaptionTrackInfo & { baseUrl: string };

export type PlayerOutcome =
  | { status: "ok"; tracks: CaptionTrack[] }
  /** Video spielbar, aber ohne Untertitel. */
  | { status: "no-captions" }
  /** Privat, gelöscht, gesperrt, altersbeschränkt … */
  | { status: "unavailable"; reason: string }
  /** YouTube verweigert den Abruf (Bot-Erkennung, Anmeldung verlangt, unerwartete Antwort). */
  | { status: "rejected"; reason: string };

const text = z.object({ simpleText: z.string().optional(), runs: z.array(z.object({ text: z.string() })).optional() }).partial();

const playerSchema = z.object({
  playabilityStatus: z.object({ status: z.string().max(100), reason: z.string().max(500).optional() }).passthrough().optional(),
  videoDetails: z.object({ videoId: z.string().max(20).optional() }).passthrough().optional(),
  captions: z
    .object({
      playerCaptionsTracklistRenderer: z
        .object({
          captionTracks: z
            .array(
              z
                .object({
                  baseUrl: z.string().max(4000),
                  name: text.optional(),
                  languageCode: z.string().max(40),
                  kind: z.string().max(20).optional(),
                  vssId: z.string().max(100).optional(),
                })
                .passthrough(),
            )
            .optional(),
        })
        .passthrough()
        .optional(),
    })
    .passthrough()
    .optional(),
});

function nameOf(n: z.infer<typeof text> | undefined): string {
  const s = n?.simpleText ?? n?.runs?.map((r) => r.text).join("") ?? "";
  return cleanLine(s).slice(0, 100);
}

function cleanLine(s: string): string {
  return s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
}

const LANGUAGE = /^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{1,8}){0,3}$/;

/**
 * Wertet die Player-Antwort aus. `videoId` muss zur Antwort passen (sonst
 * hat YouTube etwas anderes geliefert → abgelehnt).
 */
export function parsePlayerResponse(json: unknown, videoId: string): PlayerOutcome {
  const r = playerSchema.safeParse(json);
  if (!r.success) return { status: "rejected", reason: "YouTube lieferte eine unerwartete Antwort." };
  const p = r.data;
  const reported = p.videoDetails?.videoId;
  if (reported && reported !== videoId) return { status: "rejected", reason: "YouTube lieferte Angaben zu einem anderen Video." };

  const tracks: CaptionTrack[] = [];
  const seen = new Set<string>();
  for (const t of p.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? []) {
    if (tracks.length >= MAX_TRACKS) break;
    if (!LANGUAGE.test(t.languageCode)) continue;
    const kind = t.kind === "asr" ? "AUTO" : "MANUAL";
    let id = t.vssId && /^[A-Za-z0-9._-]{1,100}$/.test(t.vssId) ? t.vssId : `${kind === "AUTO" ? "a" : ""}.${t.languageCode}`;
    // Eindeutig machen, falls YouTube zwei Spuren gleicher Kennung liefert.
    for (let n = 2; seen.has(id); n++) id = `${id.replace(/~\d+$/, "")}~${n}`;
    seen.add(id);
    tracks.push({ id, language: t.languageCode, name: nameOf(t.name) || t.languageCode, kind, baseUrl: t.baseUrl });
  }
  if (tracks.length > 0) return { status: "ok", tracks };

  const status = p.playabilityStatus?.status ?? "";
  const reason = cleanLine(p.playabilityStatus?.reason ?? "").slice(0, 300);
  if (status === "OK") return { status: "no-captions" };
  // „Sign in to confirm you're not a bot“ — die Bot-Erkennung, kein Problem des Videos.
  if (/bot/i.test(reason)) return { status: "rejected", reason: "YouTube verlangt eine Bestätigung, dass kein Bot abruft." };
  if (status === "LOGIN_REQUIRED" || status === "AGE_CHECK_REQUIRED" || status === "CONTENT_CHECK_REQUIRED") {
    return { status: "unavailable", reason: "Das Video ist nur nach Anmeldung abrufbar (z. B. altersbeschränkt oder privat)." };
  }
  if (status === "UNPLAYABLE" || status === "ERROR" || status === "LIVE_STREAM_OFFLINE") {
    return { status: "unavailable", reason: reason ? `YouTube meldet: ${reason}` : "Das Video ist nicht verfügbar (privat, gelöscht oder gesperrt)." };
  }
  return { status: "rejected", reason: status ? `YouTube meldet den Zustand „${status.slice(0, 40)}“.` : "YouTube lieferte keine Angaben zum Video." };
}

/**
 * Prüft die Abrufadresse einer Spur und stellt das Format auf JSON. Nur
 * https, nur die erlaubten Ursprünge, nur `/api/timedtext`; eine
 * Übersetzung (`tlang`) wird nie angefordert. Sonst null.
 */
export function captionTrackUrl(baseUrl: string, allowedOrigins: readonly string[]): string | null {
  let u: URL;
  try {
    u = new URL(baseUrl, allowedOrigins[0]);
  } catch {
    return null;
  }
  if (!allowedOrigins.includes(u.origin)) return null;
  if (u.username || u.password || u.pathname !== "/api/timedtext") return null;
  u.searchParams.delete("tlang");
  u.searchParams.set("fmt", "json3");
  u.hash = "";
  return u.toString();
}

// ---------------------------------------------------------------------------
// Untertitel
// ---------------------------------------------------------------------------

const json3Schema = z.object({
  events: z
    .array(
      z
        .object({
          tStartMs: z.number().finite().optional(),
          dDurationMs: z.number().finite().optional(),
          segs: z.array(z.object({ utf8: z.string().optional() }).passthrough()).optional(),
        })
        .passthrough(),
    )
    .optional(),
});

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** XML-/HTML-Entities auflösen (Untertitel sind doppelt kodiert möglich: `&amp;#39;`). */
export function decodeEntities(s: string): string {
  const once = (x: string) =>
    x.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,6});/gi, (m, e: string) => {
      if (e[0] === "#") {
        const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "";
      }
      return ENTITY[e.toLowerCase()] ?? m;
    });
  const first = once(s);
  return /&(#x?[0-9a-f]+|[a-z]{2,6});/i.test(first) ? once(first) : first;
}

function fromJson3(raw: unknown): TranscriptSegment[] | null {
  const r = json3Schema.safeParse(raw);
  if (!r.success || !r.data.events) return null;
  const out: Array<{ start: number; end: number; text: string }> = [];
  for (const e of r.data.events) {
    if (!e.segs || e.tStartMs === undefined) continue;
    const t = e.segs.map((s) => s.utf8 ?? "").join("");
    if (!t.trim()) continue;
    const start = e.tStartMs / 1000;
    out.push({ start, end: start + Math.max(0, e.dDurationMs ?? 0) / 1000, text: t });
  }
  return out;
}

const XML_P = /<p\b([^>]*)>([\s\S]*?)<\/p>/g;
const XML_TEXT = /<text\b([^>]*)>([\s\S]*?)<\/text>/g;

function attr(attrs: string, name: string): number | null {
  const m = new RegExp(`\\b${name}\\s*=\\s*"([0-9.]+)"`).exec(attrs);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

function innerText(xml: string): string {
  // Unterelemente (<s>, <font>, <br/>) entfernen, Entities auflösen.
  return decodeEntities(xml.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, ""));
}

function fromXml(body: string): TranscriptSegment[] | null {
  const out: Array<{ start: number; end: number; text: string }> = [];
  let found = false;
  for (const m of body.matchAll(XML_P)) {
    found = true;
    const t = attr(m[1], "t");
    if (t === null) continue;
    const d = attr(m[1], "d") ?? 0;
    out.push({ start: t / 1000, end: (t + d) / 1000, text: innerText(m[2]) });
  }
  for (const m of body.matchAll(XML_TEXT)) {
    found = true;
    const s = attr(m[1], "start");
    if (s === null) continue;
    const d = attr(m[1], "dur") ?? 0;
    out.push({ start: s, end: s + d, text: innerText(m[2]) });
  }
  if (!found) return /<transcript\b|<timedtext\b/.test(body) ? [] : null;
  return out;
}

/**
 * Untertitel einer Spur → Abschnitte (Sekunden). null = kein bekanntes
 * Format; leere Liste = Format erkannt, aber kein Text (bei abgelehnten
 * Abrufen liefert YouTube oft eine leere Antwort mit Status 200).
 */
export function parseTimedText(body: string): TranscriptSegment[] | null {
  const trimmed = body.replace(/^﻿/, "").trim();
  if (!trimmed) return null;
  let raw: Array<{ start: number; end: number; text: string }> | null = null;
  if (trimmed.startsWith("{")) {
    try {
      raw = fromJson3(JSON.parse(trimmed));
    } catch {
      return null;
    }
  } else if (trimmed.startsWith("<")) {
    raw = fromXml(trimmed);
  }
  if (!raw) return null;
  // Automatisch erzeugte Spuren enthalten Zeilen nur aus Zeilenumbruch; die
  // fallen in normalizeSegments weg (leerer Text).
  return normalizeSegments(raw);
}
