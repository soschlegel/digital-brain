/**
 * Google Kalender (Weg 2) gegen den lokalen Schein-Server
 * (scripts/google-calendar-fake.mjs): Schalter (Admin), OAuth mit state und
 * PKCE, Token verschlüsselt, Zielkalender je Ort, Eintragen, Erneuern bei
 * abgelaufenem Access-Token, Widerruf, Fehlerbilder, Trennen.
 * Was das echte Google zusätzlich prüft (Zustimmungsbildschirm,
 * Testnutzer, Weiterleitungs-URI), lässt sich hier nicht nachbilden.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { googleCalendarAvailability, googleCalendarConfig, setGoogleCalendarEnabled, testBaseUrl } from "@/lib/calendar/google/config";
import { GoogleError } from "@/lib/calendar/google/client";
import {
  calendarTargetFor,
  disconnectGoogle,
  finishGoogleConnect,
  getGoogleConnection,
  insertGoogleEvent,
  listMyCalendars,
  setCalendarTarget,
  startGoogleConnect,
} from "@/lib/calendar/google/service";
import { createNote } from "@/lib/content/notes";
import { AccessDeniedError, NotFoundError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { setTopicMember } from "@/lib/projects/service";

import { startGoogleFake } from "../../scripts/google-calendar-fake.mjs";

import { hasTestDb, makeProject, makeUser } from "./helpers";

type Fake = {
  url: string;
  state: () => { events: Array<Record<string, unknown>>; revoked: string[]; refresh: Map<string, { revoked: boolean }>; requests: string[] };
  setMode: (m: Record<string, boolean>) => void;
  reset: () => void;
  close: () => Promise<void>;
};

describe.skipIf(!hasTestDb)("Google Kalender gegen den Schein-Server", () => {
  let fake: Fake;
  const oldEnv = process.env.GOOGLE_CALENDAR_TEST_BASE_URL;

  beforeAll(async () => {
    fake = (await startGoogleFake()) as Fake;
    process.env.GOOGLE_CALENDAR_TEST_BASE_URL = fake.url;
  });
  afterAll(async () => {
    await prisma.instanceSetting.deleteMany({ where: { key: "calendar.google.enabled" } });
    process.env.GOOGLE_CALENDAR_TEST_BASE_URL = oldEnv;
    await fake.close();
  });
  beforeEach(() => fake.setMode({}));

  /** Browser spielen: Zustimmung beim Schein-Server, Rücksprung-Parameter lesen. */
  async function consent(url: string): Promise<URLSearchParams> {
    const res = await fetch(url, { redirect: "manual" });
    expect(res.status).toBe(302);
    return new URL(res.headers.get("location")!).searchParams;
  }

  async function connect(actor: Parameters<typeof startGoogleConnect>[0]) {
    const q = await consent(await startGoogleConnect(actor));
    return finishGoogleConnect(actor, { code: q.get("code"), state: q.get("state"), error: q.get("error") });
  }

  it("Testadresse wirkt nur mit Test-Datenbank und localhost", () => {
    expect(testBaseUrl({ GOOGLE_CALENDAR_TEST_BASE_URL: "http://127.0.0.1:9", DATABASE_URL: "postgresql://x@h/prod" } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(testBaseUrl({ GOOGLE_CALENDAR_TEST_BASE_URL: "http://evil.example:9", DATABASE_URL: "postgresql://x@h/a_test" } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(testBaseUrl({ GOOGLE_CALENDAR_TEST_BASE_URL: "http://127.0.0.1:9/", DATABASE_URL: "postgresql://x@h/a_e2e" } as unknown as NodeJS.ProcessEnv)).toBe("http://127.0.0.1:9");
    const prod = googleCalendarConfig({ AUTH_GOOGLE_ID: "id", AUTH_GOOGLE_SECRET: "s", AUTH_URL: "https://brain.example.de", DATABASE_URL: "postgresql://x@h/prod", GOOGLE_CALENDAR_TEST_BASE_URL: "http://127.0.0.1:9" } as unknown as NodeJS.ProcessEnv)!;
    expect(prod.tokenUrl).toBe("https://oauth2.googleapis.com/token");
    expect(prod.apiBase).toBe("https://www.googleapis.com/calendar/v3");
    expect(prod.redirectUri).toBe("https://brain.example.de/api/kalender/google/callback");
    expect(googleCalendarConfig({ AUTH_URL: "https://brain.example.de", DATABASE_URL: "postgresql://x@h/prod" } as unknown as NodeJS.ProcessEnv)).toBeNull();
  });

  it("verbinden, Zielkalender, eintragen, erneuern, Fehler, Widerruf, trennen", async () => {
    const admin = await makeUser("ADMIN");
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id, ["familie", "zu"]);
    const [familie, zu] = project.topics;

    // Standard aus → unsichtbar, nichts geht
    await prisma.instanceSetting.deleteMany({ where: { key: "calendar.google.enabled" } });
    expect((await googleCalendarAvailability()).available).toBe(false);
    await expect(startGoogleConnect(actor)).rejects.toBeInstanceOf(ValidationError);
    await expect(setGoogleCalendarEnabled(actor, true)).rejects.toBeInstanceOf(AccessDeniedError);
    await setGoogleCalendarEnabled(admin.actor, true);
    expect((await googleCalendarAvailability()).available).toBe(true);

    // Zustimmungs-Adresse: Bereiche, offline, consent, PKCE, state
    const authUrl = new URL(await startGoogleConnect(actor));
    expect(authUrl.origin).toBe(fake.url);
    expect(authUrl.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.events");
    expect(authUrl.searchParams.get("access_type")).toBe("offline");
    expect(authUrl.searchParams.get("prompt")).toBe("consent");
    expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(authUrl.searchParams.get("redirect_uri")).toMatch(/\/api\/kalender\/google\/callback$/);
    const q = await consent(authUrl.toString());

    // state gehört zu einem anderen Nutzer → abgelehnt (und verbraucht)
    const other = await makeUser();
    expect(await finishGoogleConnect(other.actor, { code: q.get("code"), state: q.get("state") })).toEqual({ ok: false, code: "state" });
    expect(await finishGoogleConnect(actor, { code: q.get("code"), state: q.get("state") })).toEqual({ ok: false, code: "state" });

    // richtig verbunden
    expect(await connect(actor)).toEqual({ ok: true });
    const row = await prisma.calendarConnection.findUniqueOrThrow({ where: { userId: user.id } });
    expect(row.refreshTokenEnc.startsWith("v1.")).toBe(true);
    const rawRefresh = [...fake.state().refresh.keys()].at(-1)!;
    expect(row.refreshTokenEnc).not.toContain(rawRefresh);
    expect(row.accountEmail).toBe("schein@example.org");
    expect(await getGoogleConnection(actor)).toMatchObject({ status: "CONNECTED", accountEmail: "schein@example.org" });
    expect(JSON.stringify(await getGoogleConnection(actor))).not.toContain(rawRefresh);
    expect(await prisma.calendarOAuthState.count({ where: { userId: user.id } })).toBe(0);

    // Zielkalender: nur eigene, nur sichtbare Orte; Topic → sonst Projekt
    const cals = await listMyCalendars(actor);
    expect(cals.map((c) => c.summary)).toEqual(["Familie", "schein@example.org"]);
    await expect(setCalendarTarget(actor, { projectId: project.id, topicId: familie.id }, "fremd@example.org")).rejects.toBeInstanceOf(ValidationError);
    await setCalendarTarget(actor, { projectId: project.id, topicId: null }, "schein@example.org");
    await setCalendarTarget(actor, { projectId: project.id, topicId: familie.id }, "familie@group.calendar.google.com");
    expect((await calendarTargetFor(user.id, { projectId: project.id, topicId: familie.id }))?.calendarName).toBe("Familie");
    expect((await calendarTargetFor(user.id, { projectId: project.id, topicId: zu.id }))?.calendarName).toBe("schein@example.org");
    await setTopicMember(actor, zu.id, other.user.id, "NONE");
    await prisma.projectMember.create({ data: { projectId: project.id, userId: other.user.id, role: "VIEWER" } });
    await expect(setCalendarTarget(other.actor, { projectId: project.id, topicId: zu.id }, "x")).rejects.toBeInstanceOf(NotFoundError);

    // Eintragen: ganztägig und mit Zeitzone
    const note = await createNote(actor, { projectId: project.id, topicId: familie.id, title: "Besuch", content: "Morgen Besuch Eltern" });
    const r = await insertGoogleEvent(actor, { noteId: note.id, key: "text:0123456789abcdef", event: { title: "Besuch Eltern", date: "2030-05-02", allDay: true, description: "x" } });
    expect(r.calendarName).toBe("Familie");
    expect(r.eventUrl).toMatch(/^https:\/\/www\.google\.com\/calendar\/event\?eid=/);
    await insertGoogleEvent(actor, { noteId: note.id, key: "text:0123456789abcdee", event: { title: "Kaffee", date: "2030-05-02", allDay: false, startTime: "15:30", durationMinutes: 30 } });
    const [ev1, ev2] = fake.state().events;
    expect(ev1).toMatchObject({ calendarId: "familie@group.calendar.google.com", summary: "Besuch Eltern", start: { date: "2030-05-02" }, end: { date: "2030-05-03" } });
    expect(ev2).toMatchObject({ start: { dateTime: "2030-05-02T15:30:00", timeZone: "Europe/Berlin" }, end: { dateTime: "2030-05-02T16:00:00", timeZone: "Europe/Berlin" } });
    expect((ev1.source as { url: string }).url).toContain(`/notizen/${note.id}`);
    expect(await prisma.calendarEntry.findFirst({ where: { noteId: note.id, key: "text:0123456789abcdef" } })).toMatchObject({ way: "GOOGLE", calendarId: "familie@group.calendar.google.com" });

    // Access-Token bei Google abgelaufen (lokal noch gültig) → 401 → erneuern → klappt
    fake.setMode({ expireAccess: true });
    fake.setMode({});
    const before = (await prisma.calendarConnection.findUniqueOrThrow({ where: { userId: user.id } })).accessTokenEnc;
    await insertGoogleEvent(actor, { noteId: note.id, key: "text:0123456789abcded", event: { title: "Nach Erneuern", date: "2030-05-03", allDay: true } });
    expect((await prisma.calendarConnection.findUniqueOrThrow({ where: { userId: user.id } })).accessTokenEnc).not.toBe(before);
    expect(fake.state().events.at(-1)).toMatchObject({ summary: "Nach Erneuern" });

    // Calendar API im Cloud-Projekt nicht aktiviert → verständliche Meldung
    fake.setMode({ apiDisabled: true });
    await expect(insertGoogleEvent(actor, { noteId: note.id, key: "text:0123456789abcdec", event: { title: "x", date: "2030-05-03", allDay: true } })).rejects.toThrow(/Calendar API .* nicht aktiviert/);
    fake.setMode({});

    // Kein Recht an der Notiz → nichts
    const hidden = await createNote(actor, { projectId: project.id, topicId: zu.id, title: "geheim", content: "" });
    await expect(insertGoogleEvent(other.actor, { noteId: hidden.id, key: "text:0123456789abcdeb", event: { title: "x", date: "2030-05-03", allDay: true } })).rejects.toThrow();

    // Bei Google widerrufen → beim nächsten Erneuern „getrennt“
    for (const t of fake.state().refresh.values()) t.revoked = true;
    await prisma.calendarConnection.update({ where: { userId: user.id }, data: { accessExpiresAt: new Date(0) } });
    const err = await insertGoogleEvent(actor, { noteId: note.id, key: "text:0123456789abcdea", event: { title: "x", date: "2030-05-03", allDay: true } }).catch((e) => e);
    expect(err).toBeInstanceOf(GoogleError);
    expect((err as GoogleError).kind).toBe("revoked");
    expect((await getGoogleConnection(actor))?.status).toBe("REVOKED");

    // Neu verbinden, dann trennen: Widerruf bei Google, alles gelöscht
    expect(await connect(actor)).toEqual({ ok: true });
    const revokedBefore = fake.state().revoked.length;
    expect(await disconnectGoogle(actor)).toEqual({ revoked: true });
    expect(fake.state().revoked.length).toBe(revokedBefore + 1);
    expect(await getGoogleConnection(actor)).toBeNull();
    expect(await prisma.calendarTarget.count({ where: { userId: user.id } })).toBe(0);
  });

  it("Fehlerbilder beim Verbinden: abgelehnt, Bereich fehlt, kein Refresh-Token, abgelaufener state", async () => {
    const admin = await makeUser("ADMIN");
    await setGoogleCalendarEnabled(admin.actor, true);
    const { actor } = await makeUser();
    fake.setMode({ deny: true });
    expect(await connect(actor)).toEqual({ ok: false, code: "abgelehnt" });
    fake.setMode({ partialScope: true });
    expect(await connect(actor)).toEqual({ ok: false, code: "bereich" });
    fake.setMode({ noRefresh: true });
    expect(await connect(actor)).toEqual({ ok: false, code: "kein-refresh" });
    fake.setMode({});
    const q = await consent(await startGoogleConnect(actor));
    expect(await finishGoogleConnect(actor, { code: q.get("code"), state: q.get("state") }, new Date(Date.now() + 11 * 60_000))).toEqual({ ok: false, code: "state" });
    expect(await getGoogleConnection(actor)).toBeNull();
    // API-Key-Akteure dürfen nicht verbinden
    await expect(startGoogleConnect({ ...actor, kind: "apiKey", apiKeyId: "k", scopes: [] })).rejects.toBeInstanceOf(AccessDeniedError);
  });
});
