/**
 * Google Kalender (Weg 2): Konto verbinden (eigener OAuth-Ablauf mit PKCE
 * und `state`, getrennt von der Anmeldung), trennen (Widerruf bei Google),
 * Zielkalender je Person und Ort, Termin anlegen. Rechte über lib/access;
 * Tokens nur verschlüsselt (secret-box), nie in Antworten oder Logs.
 */
import { createHash, randomBytes } from "node:crypto";

import { z } from "zod";

import { listVisibleProjects, requireEntryRole, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { openSecret, sealSecret } from "@/lib/crypto/secret-box";
import { AccessDeniedError, NotFoundError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

import { recordCalendarEntry } from "../entries";
import { recordSourceCalendarEntry, requireSourceCalendarRight, sourceAbsoluteUrl, type CalendarSourceType } from "../source-entries";
import { calendarEventSchema, eventApiTimes, type CalendarEventInput } from "../event";
import { noteAbsoluteUrl, SUGGESTION_KEY_RE } from "../suggest";

import { createGoogleClient, GoogleError, type GoogleCalendar, type GoogleClient } from "./client";
import { GOOGLE_CALENDAR_SCOPES, googleCalendarAvailability, googleCalendarConfig } from "./config";

const REFRESH_PURPOSE = "calendar.google";
const ACCESS_PURPOSE = "calendar.google.access";
const STATE_TTL_MS = 10 * 60_000;

/** Nur Web-Sitzungen: Konto verbinden und Zielkalender sind persönliche Einstellungen. */
function requireSession(actor: Actor) {
  if (actor.kind !== "session") throw new AccessDeniedError("Nur in der Web-Oberfläche möglich.");
}

async function requireAvailable(): Promise<GoogleClient> {
  const av = await googleCalendarAvailability();
  const cfg = googleCalendarConfig();
  if (!av.available || !cfg) throw new ValidationError("Direktes Eintragen in Google Kalender ist auf dieser Instanz noch nicht eingerichtet.");
  return createGoogleClient(cfg);
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const b64url = (b: Buffer) => b.toString("base64url");

// ---------------------------------------------------------------------------
// Verbinden und Trennen
// ---------------------------------------------------------------------------

/** Beginnt den OAuth-Ablauf: Adresse der Google-Zustimmungsseite. */
export async function startGoogleConnect(actor: Actor, now = new Date()): Promise<string> {
  requireSession(actor);
  const client = await requireAvailable();
  const state = b64url(randomBytes(32));
  const verifier = b64url(randomBytes(48));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  await prisma.$transaction([
    prisma.calendarOAuthState.deleteMany({ where: { OR: [{ userId: actor.userId }, { expiresAt: { lt: now } }] } }),
    prisma.calendarOAuthState.create({
      data: { userId: actor.userId, stateHash: sha256(state), verifierEnc: sealSecret(verifier, REFRESH_PURPOSE), expiresAt: new Date(now.getTime() + STATE_TTL_MS) },
    }),
  ]);
  return client.authorizationUrl({ state, codeChallenge: challenge, scopes: GOOGLE_CALENDAR_SCOPES });
}

/** Feste Fehlerkennungen für den Rücksprung (nie freier Text in der Adresse). */
export type ConnectErrorCode = "abgelehnt" | "state" | "bereich" | "kein-refresh" | "zugangsdaten" | "api" | "netz" | "unbekannt";

export class ConnectError extends ValidationError {
  constructor(readonly code: ConnectErrorCode) {
    super(CONNECT_ERROR_TEXT[code]);
  }
}

export const CONNECT_ERROR_TEXT: Record<ConnectErrorCode, string> = {
  abgelehnt: "Google hat den Zugriff nicht erlaubt (abgebrochen oder abgelehnt). Ist die App bei Google im Status „Test“, muss dein Google-Konto als Testnutzer eingetragen sein.",
  state: "Der Anmeldevorgang ist abgelaufen oder gehört zu einer anderen Sitzung. Bitte noch einmal verbinden.",
  bereich: "Es wurden nicht beide Kalender-Berechtigungen erlaubt. Bitte noch einmal verbinden und beide Häkchen setzen.",
  "kein-refresh": "Google hat keinen dauerhaften Zugriff erteilt. Entferne die App unter myaccount.google.com → Sicherheit → Drittanbieter-Zugriff und verbinde neu.",
  zugangsdaten: "Google lehnt die Zugangsdaten der App ab (AUTH_GOOGLE_ID/AUTH_GOOGLE_SECRET bzw. Weiterleitungs-URI prüfen).",
  api: "Die Google Calendar API ist im Google-Cloud-Projekt nicht aktiviert.",
  netz: "Google war nicht erreichbar. Bitte später noch einmal versuchen.",
  unbekannt: "Verbinden mit Google ist fehlgeschlagen.",
};

function connectCode(err: unknown): ConnectErrorCode {
  if (err instanceof ConnectError) return err.code;
  if (err instanceof GoogleError) {
    if (err.kind === "client") return "zugangsdaten";
    if (err.kind === "api-disabled") return "api";
    if (err.kind === "scope") return "bereich";
    if (err.kind === "network") return "netz";
    if (err.kind === "denied" || err.kind === "revoked") return "abgelehnt";
  }
  return "unbekannt";
}

/**
 * Rücksprung von Google: `state` prüfen (gehört zu diesem Nutzer, höchstens
 * 10 Minuten alt, nur einmal), Code mit PKCE-Verifier eintauschen, Bereiche
 * prüfen, Refresh-Token verschlüsselt speichern. Liefert eine feste
 * Fehlerkennung statt zu werfen (für die Weiterleitung).
 */
export async function finishGoogleConnect(actor: Actor, q: { code?: string | null; state?: string | null; error?: string | null }, now = new Date()): Promise<{ ok: true } | { ok: false; code: ConnectErrorCode }> {
  try {
    requireSession(actor);
    const client = await requireAvailable();
    const state = z.string().min(20).max(200).safeParse(q.state);
    if (!state.success) throw new ConnectError("state");
    const row = await prisma.calendarOAuthState.findUnique({ where: { stateHash: sha256(state.data) } });
    if (row) await prisma.calendarOAuthState.delete({ where: { id: row.id } });
    if (!row || row.userId !== actor.userId || row.expiresAt < now) throw new ConnectError("state");
    if (q.error) throw new ConnectError(q.error === "access_denied" ? "abgelehnt" : "unbekannt");
    const code = z.string().min(1).max(2000).safeParse(q.code);
    if (!code.success) throw new ConnectError("unbekannt");

    const tokens = await client.exchangeCode(code.data, openSecret(row.verifierEnc, REFRESH_PURPOSE));
    const granted = new Set((tokens.scope ?? "").split(/\s+/).filter(Boolean));
    if (!GOOGLE_CALENDAR_SCOPES.every((s) => granted.has(s))) {
      // Unvollständig erlaubt: gleich wieder freigeben, nichts speichern.
      await client.revoke(tokens.refresh_token ?? tokens.access_token).catch(() => false);
      throw new ConnectError("bereich");
    }
    if (!tokens.refresh_token) throw new ConnectError("kein-refresh");
    const calendars = await client.listCalendars(tokens.access_token);
    const accountEmail = calendars.find((c) => c.primary)?.id ?? null;
    const data = {
      accountEmail,
      refreshTokenEnc: sealSecret(tokens.refresh_token, REFRESH_PURPOSE),
      accessTokenEnc: sealSecret(tokens.access_token, ACCESS_PURPOSE),
      accessExpiresAt: new Date(now.getTime() + Math.max(60, tokens.expires_in) * 1000),
      scopes: [...granted].join(" "),
      status: "CONNECTED" as const,
      lastError: null,
      connectedAt: now,
    };
    await prisma.$transaction(async (tx) => {
      await tx.calendarConnection.upsert({ where: { userId: actor.userId }, create: { userId: actor.userId, ...data }, update: data });
      await audit({ actor, action: "calendar.connect", entityType: "CalendarConnection", entityId: actor.userId, details: { accountEmail } }, tx);
    });
    return { ok: true };
  } catch (err) {
    const code = connectCode(err);
    if (code === "unbekannt") console.error("[kalender] Verbinden fehlgeschlagen:", err instanceof Error ? err.message : err);
    return { ok: false, code };
  }
}

/** Trennen: Token bei Google widerrufen und hier löschen (samt Zielkalendern). */
export async function disconnectGoogle(actor: Actor): Promise<{ revoked: boolean }> {
  requireSession(actor);
  const conn = await prisma.calendarConnection.findUnique({ where: { userId: actor.userId } });
  if (!conn) return { revoked: true };
  let revoked = false;
  const cfg = googleCalendarConfig();
  if (cfg) {
    try {
      revoked = await createGoogleClient(cfg).revoke(openSecret(conn.refreshTokenEnc, REFRESH_PURPOSE));
    } catch {
      revoked = false;
    }
  }
  await prisma.$transaction(async (tx) => {
    await tx.calendarConnection.delete({ where: { userId: actor.userId } });
    await tx.calendarTarget.deleteMany({ where: { userId: actor.userId } });
    await audit({ actor, action: "calendar.disconnect", entityType: "CalendarConnection", entityId: actor.userId, details: { revoked } }, tx);
  });
  return { revoked };
}

export type ConnectionSummary = { status: "CONNECTED" | "REVOKED"; accountEmail: string | null; connectedAt: Date; lastError: string | null } | null;

export async function getGoogleConnection(actor: Actor): Promise<ConnectionSummary> {
  const c = await prisma.calendarConnection.findUnique({ where: { userId: actor.userId } });
  return c ? { status: c.status, accountEmail: c.accountEmail, connectedAt: c.connectedAt, lastError: c.lastError } : null;
}

/** Gültiges Access-Token (bei Bedarf erneuert). Widerrufen → Verbindung „getrennt“. */
async function accessToken(client: GoogleClient, userId: string, opts: { forceRefresh?: boolean } = {}, now = new Date()): Promise<string> {
  const c = await prisma.calendarConnection.findUnique({ where: { userId } });
  if (!c) throw new ValidationError("Kein Google-Konto verbunden (Einstellungen → Kalender).");
  if (c.status === "REVOKED") throw new GoogleError("revoked");
  if (!opts.forceRefresh && c.accessTokenEnc && c.accessExpiresAt && c.accessExpiresAt.getTime() > now.getTime() + 60_000) {
    return openSecret(c.accessTokenEnc, ACCESS_PURPOSE);
  }
  try {
    const t = await client.refresh(openSecret(c.refreshTokenEnc, REFRESH_PURPOSE));
    await prisma.calendarConnection.update({
      where: { userId },
      data: {
        accessTokenEnc: sealSecret(t.access_token, ACCESS_PURPOSE),
        accessExpiresAt: new Date(now.getTime() + Math.max(60, t.expires_in) * 1000),
        ...(t.refresh_token ? { refreshTokenEnc: sealSecret(t.refresh_token, REFRESH_PURPOSE) } : {}),
        lastError: null,
      },
    });
    return t.access_token;
  } catch (err) {
    if (err instanceof GoogleError && err.kind === "revoked") {
      await prisma.calendarConnection.update({ where: { userId }, data: { status: "REVOKED", accessTokenEnc: null, lastError: err.message } });
    }
    throw err;
  }
}

/** Mit Access-Token aufrufen; bei 401 einmal erneuern und wiederholen. */
async function withToken<T>(client: GoogleClient, userId: string, fn: (token: string) => Promise<T>): Promise<T> {
  try {
    return await fn(await accessToken(client, userId));
  } catch (err) {
    if (err instanceof GoogleError && err.kind === "unauthorized") return fn(await accessToken(client, userId, { forceRefresh: true }));
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Zielkalender je Person und Ort
// ---------------------------------------------------------------------------

/** Eigene Google-Kalender mit Schreibrecht (live von Google). */
export async function listMyCalendars(actor: Actor): Promise<GoogleCalendar[]> {
  requireSession(actor);
  const client = await requireAvailable();
  return withToken(client, actor.userId, (t) => client.listCalendars(t));
}

export type Place = { projectId: string; topicId: string | null };
export const placeKey = (p: Place) => (p.topicId ? `t:${p.topicId}` : `p:${p.projectId}`);

export type CalendarPlace = Place & { label: string; key: string; target: { calendarId: string; calendarName: string } | null };

/** Lesbare Orte (Projekt direkt, Topics) mit dem eigenen Zielkalender. */
export async function listCalendarPlaces(actor: Actor): Promise<CalendarPlace[]> {
  requireSession(actor);
  const views = await listVisibleProjects(actor);
  const targets = new Map((await prisma.calendarTarget.findMany({ where: { userId: actor.userId } })).map((t) => [t.placeKey, t]));
  const out: CalendarPlace[] = [];
  for (const v of views) {
    const p = { projectId: v.project.id, topicId: null };
    const pt = targets.get(placeKey(p));
    // Projekt-Eintrag auch ohne Projekt-Leserecht: als Rückfall für seine Topics.
    out.push({ ...p, key: placeKey(p), label: v.project.name, target: pt ? { calendarId: pt.calendarId, calendarName: pt.calendarName } : null });
    for (const t of v.topics) {
      const tp = { projectId: v.project.id, topicId: t.id };
      const tt = targets.get(placeKey(tp));
      out.push({ ...tp, key: placeKey(tp), label: `${v.project.name} › ${t.name}`, target: tt ? { calendarId: tt.calendarId, calendarName: tt.calendarName } : null });
    }
  }
  return out;
}

/**
 * Zielkalender für einen Ort setzen (null = entfernen). Nur Kalender aus der
 * eigenen Liste mit Schreibrecht; der Ort muss sichtbar sein.
 */
export async function setCalendarTarget(actor: Actor, place: Place, calendarId: string | null): Promise<void> {
  requireSession(actor);
  const views = await listVisibleProjects(actor);
  const view = views.find((v) => v.project.id === place.projectId);
  if (!view || (place.topicId && !view.topics.some((t) => t.id === place.topicId))) throw new NotFoundError();
  const key = placeKey(place);
  if (!calendarId) {
    await prisma.calendarTarget.deleteMany({ where: { userId: actor.userId, placeKey: key } });
    return;
  }
  const cal = (await listMyCalendars(actor)).find((c) => c.id === calendarId);
  if (!cal) throw new ValidationError("Diesen Kalender gibt es in deinem Google-Konto nicht (oder ohne Schreibrecht).");
  await prisma.calendarTarget.upsert({
    where: { userId_placeKey: { userId: actor.userId, placeKey: key } },
    create: { userId: actor.userId, placeKey: key, projectId: place.projectId, topicId: place.topicId, calendarId: cal.id, calendarName: cal.summary },
    update: { calendarId: cal.id, calendarName: cal.summary },
  });
}

/** Zielkalender eines Ortes: der des Topics, sonst der des Projekts. */
export async function calendarTargetFor(userId: string, place: Place) {
  const keys = place.topicId ? [placeKey(place), placeKey({ projectId: place.projectId, topicId: null })] : [placeKey(place)];
  const rows = await prisma.calendarTarget.findMany({ where: { userId, placeKey: { in: keys } } });
  return keys.map((k) => rows.find((r) => r.placeKey === k)).find(Boolean) ?? null;
}

// ---------------------------------------------------------------------------
// Eintragen
// ---------------------------------------------------------------------------

/**
 * Termin im Zielkalender des Ortes anlegen (Leserecht an der Notiz genügt:
 * es ist der eigene Kalender). Merkt den Vorschlag als GOOGLE samt Link.
 */
export async function insertGoogleEvent(actor: Actor, raw: { noteId: string; key: string; event: CalendarEventInput }): Promise<{ eventUrl: string | null; calendarName: string }> {
  requireSession(actor);
  const client = await requireAvailable();
  const key = z.string().regex(SUGGESTION_KEY_RE).parse(raw.key);
  const ev = calendarEventSchema.parse(raw.event);
  const note = await prisma.note.findUnique({ where: { id: z.string().min(1).max(100).parse(raw.noteId) }, select: { id: true, projectId: true, topicId: true, archivedAt: true } });
  if (!note) throw new NotFoundError("Notiz nicht gefunden.");
  // Vor dem Anlegen beim Anbieter prüfen: archivierte Projekte, Topics und Notizen nehmen keine Einträge an (Regel 7).
  await requireEntryRole(actor, note, "VIEWER", { changes: true });
  const target = await calendarTargetFor(actor.userId, note);
  if (!target) throw new ValidationError("Für diesen Ort ist kein Zielkalender gewählt (Einstellungen → Kalender).");
  const url = await noteAbsoluteUrl(note);
  const created = await withToken(client, actor.userId, (t) =>
    client.insertEvent(t, target.calendarId, {
      summary: ev.title,
      description: ev.description || undefined,
      ...eventApiTimes(ev),
      ...(/^https?:\/\//.test(url) ? { source: { title: "Digital Brain", url } } : {}),
    }),
  );
  await recordCalendarEntry(actor, { noteId: note.id, key, way: "GOOGLE", event: ev, eventUrl: created.htmlLink, externalId: created.id, calendarId: target.calendarId });
  return { eventUrl: created.htmlLink, calendarName: target.calendarName };
}

/** Wie `insertGoogleEvent`, für Terminvorschläge an Dateien und Links (Erstauswertung). */
export async function insertGoogleEventForSource(
  actor: Actor,
  raw: { sourceType: CalendarSourceType; sourceId: string; key: string; event: CalendarEventInput },
): Promise<{ eventUrl: string | null; calendarName: string }> {
  requireSession(actor);
  const client = await requireAvailable();
  const key = z.string().regex(SUGGESTION_KEY_RE).parse(raw.key);
  const ev = calendarEventSchema.parse(raw.event);
  const place = await requireSourceCalendarRight(actor, raw.sourceType, raw.sourceId, "GOOGLE");
  const target = await calendarTargetFor(actor.userId, place);
  if (!target) throw new ValidationError("Für diesen Ort ist kein Zielkalender gewählt (Einstellungen → Kalender).");
  const url = await sourceAbsoluteUrl(raw.sourceType, raw.sourceId);
  const created = await withToken(client, actor.userId, (t) =>
    client.insertEvent(t, target.calendarId, {
      summary: ev.title,
      description: ev.description || undefined,
      ...eventApiTimes(ev),
      ...(/^https?:\/\//.test(url) ? { source: { title: "Digital Brain", url } } : {}),
    }),
  );
  await recordSourceCalendarEntry(actor, { sourceType: raw.sourceType, sourceId: raw.sourceId, key, way: "GOOGLE", event: ev, eventUrl: created.htmlLink, externalId: created.id, calendarId: target.calendarId });
  return { eventUrl: created.htmlLink, calendarName: target.calendarName };
}
