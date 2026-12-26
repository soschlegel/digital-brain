/**
 * YouTube-Untertitel als Transkript eines Links gegen die Testdatenbank, mit
 * Schein-Abruf (kein Netz): Erfolg mit Audit und Index-Job, keine
 * Untertitel, abgelehnt (vorhandenes Transkript bleibt), Schalter aus, kein
 * Video, Archiv (Regel 7), Rechte (VIEWER liest, holt nicht), Anfragegrenze,
 * Sprachwahl ersetzt, neue Adresse verwirft, Index mit Zeitmarke und Treffer
 * mit Sprungmarke, „Als Notiz übernehmen“, MCP `get_link`.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

import * as route from "@/app/api/mcp/route";
import { createApiKey } from "@/lib/auth/api-keys";
import { BOOKMARK_FETCH_ENABLED_KEY } from "@/lib/bookmarks/fetch-settings";
import { createBookmark, updateBookmark } from "@/lib/bookmarks/service";
import { bookmarkTranscriptToNote, fetchBookmarkTranscript, getBookmarkTranscript, NOT_YOUTUBE, YOUTUBE_FETCH_DISABLED } from "@/lib/bookmarks/transcript";
import type { YoutubeHttp } from "@/lib/bookmarks/youtube-fetch";
import { PageFetchError } from "@/lib/bookmarks/fetch-http";
import { getNote } from "@/lib/content/notes";
import { AccessDeniedError, AppError, ArchivedProjectError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { setProjectArchived } from "@/lib/projects/archive";
import { runIndexJob } from "@/lib/rag/indexing";
import { formatPosition } from "@/lib/rag/search";
import { resetRateLimits } from "@/lib/rate-limit";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";

import { hasTestDb, makeProject, makeUser } from "./helpers";
import { searchHits as search } from "./search-hits";

const VIDEO = "Tst_Vid-01A";
const VIDEO2 = "Tst_Vid-02B";
const URL1 = `https://www.youtube.com/watch?v=${VIDEO}`;

function fakeVector(text: string): number[] {
  const v = new Array<number>(384).fill(0);
  for (const w of text.toLowerCase().replace(/^(query|passage): /, "").match(/[\p{L}\p{N}]+/gu) ?? []) {
    let h = 7;
    for (const c of w) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    v[h % 384] += 1;
  }
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}
const fakeEmbed = async (texts: string[]) => texts.map(fakeVector);

function playerJson(videoId: string, tracks: Array<{ lang: string; asr?: boolean; name?: string }>) {
  return JSON.stringify({
    playabilityStatus: { status: "OK" },
    videoDetails: { videoId },
    captions: {
      playerCaptionsTracklistRenderer: {
        captionTracks: tracks.map((t) => ({
          baseUrl: `https://www.youtube.com/api/timedtext?v=${videoId}&lang=${t.lang}${t.asr ? "&kind=asr" : ""}`,
          name: { simpleText: t.name ?? t.lang },
          languageCode: t.lang,
          ...(t.asr ? { kind: "asr" } : {}),
          vssId: `${t.asr ? "a" : ""}.${t.lang}`,
        })),
      },
    },
  });
}

/** Untertitel je Sprache; das Wort „Zauberwort…“ steht nur bei 1:23. */
function captions(lang: string): string {
  return JSON.stringify({
    events: [
      { tStartMs: 0, dDurationMs: 4000, segs: [{ utf8: lang === "de" ? "Willkommen zum Versuch" : "Welcome to the test" }] },
      { tStartMs: 83_000, dDurationMs: 3000, segs: [{ utf8: lang === "de" ? "Hier fällt das Zauberwort Quittenbaum" : "Here comes the word quince" }] },
    ],
  });
}

/** Schein-YouTube: Spuren Deutsch (manuell) + Englisch (automatisch). */
function youtube(opts: { tracks?: Array<{ lang: string; asr?: boolean; name?: string }>; fail?: Error; empty?: boolean } = {}): { http: YoutubeHttp; calls: number } {
  const state = { calls: 0 };
  const http: YoutubeHttp = async (req) => {
    state.calls++;
    if (opts.fail) throw opts.fail;
    if (req.method === "POST") {
      const videoId = (JSON.parse(req.body!) as { videoId: string }).videoId;
      return { contentType: "application/json", body: playerJson(videoId, opts.tracks ?? [{ lang: "de", name: "Deutsch" }, { lang: "en", asr: true, name: "Englisch (automatisch erzeugt)" }]) };
    }
    if (opts.empty) return { contentType: "text/xml", body: "" };
    return { contentType: "application/json", body: captions(new URL(req.url).searchParams.get("lang") ?? "") };
  };
  return {
    http,
    get calls() {
      return state.calls;
    },
  };
}

async function enable(on: boolean) {
  if (on) await prisma.instanceSetting.upsert({ where: { key: BOOKMARK_FETCH_ENABLED_KEY }, create: { key: BOOKMARK_FETCH_ENABLED_KEY, value: true }, update: { value: true } });
  else await prisma.instanceSetting.deleteMany({ where: { key: BOOKMARK_FETCH_ENABLED_KEY } });
}

async function setup() {
  const owner = await makeUser();
  const project = await makeProject(owner.user.id);
  const link = await createBookmark(owner.actor, { projectId: project.id, url: URL1, title: "Versuchsvideo" });
  return { owner, project, link };
}

describe.skipIf(!hasTestDb)("YouTube-Transkript am Link", () => {
  beforeEach(async () => {
    resetRateLimits();
    await enable(true);
  });
  afterEach(() => enable(false));
  afterAll(() => enable(false));

  it("Erfolg: Vorgabe deutsch manuell, gespeichert mit Spuren, Audit, Ereignis und Index-Job", async () => {
    const { owner, link } = await setup();
    const yt = youtube();
    const r = await fetchBookmarkTranscript(owner.actor, link.id, {}, { http: yt.http });
    expect(r).toEqual({ ok: true, language: "de", kind: "MANUAL", segments: 2 });
    expect(yt.calls).toBe(2);
    const v = await getBookmarkTranscript(owner.actor, link.id);
    expect(v.videoId).toBe(VIDEO);
    expect(v.transcript?.segments).toEqual([
      { start: 0, end: 4, text: "Willkommen zum Versuch" },
      { start: 83, end: 86, text: "Hier fällt das Zauberwort Quittenbaum" },
    ]);
    expect(v.transcript?.kind).toBe("MANUAL");
    expect(v.tracks.map((t) => t.id)).toEqual([".de", "a.en"]);
    expect(v.error).toBeNull();
    expect(v.canFetch).toBe(true);
    const audit = await prisma.auditLog.findFirst({ where: { action: "bookmark.transcript_fetch", entityId: link.id } });
    expect(audit?.details).toMatchObject({ videoId: VIDEO, ok: true, language: "de", kind: "MANUAL" });
    expect(await prisma.job.count({ where: { type: "rag.index", payload: { path: ["sourceId"], equals: link.id } } })).toBeGreaterThan(0);
    // `updatedAt` des Links bleibt (Abruf ist keine Bearbeitung)
    const after = await prisma.bookmark.findUniqueOrThrow({ where: { id: link.id } });
    expect(after.updatedAt.getTime()).toBe(link.updatedAt.getTime());
  });

  it("Sprachwahl ersetzt; fehlende Spur → Fehler, Transkript bleibt", async () => {
    const { owner, link } = await setup();
    await fetchBookmarkTranscript(owner.actor, link.id, {}, { http: youtube().http });
    const r = await fetchBookmarkTranscript(owner.actor, link.id, { trackId: "a.en" }, { http: youtube().http });
    expect(r).toMatchObject({ ok: true, language: "en", kind: "AUTO" });
    const v = await getBookmarkTranscript(owner.actor, link.id);
    expect(v.transcript?.segments[1].text).toBe("Here comes the word quince");
    expect(v.transcript?.kind).toBe("AUTO");
    expect(await prisma.bookmarkTranscript.count({ where: { bookmarkId: link.id } })).toBe(1);

    const miss = await fetchBookmarkTranscript(owner.actor, link.id, { trackId: ".ja" }, { http: youtube().http });
    expect(miss).toMatchObject({ ok: false, code: "TRACK_MISSING" });
    const v2 = await getBookmarkTranscript(owner.actor, link.id);
    expect(v2.transcript?.language).toBe("en");
    expect(v2.error?.code).toBe("TRACK_MISSING");
    await expect(fetchBookmarkTranscript(owner.actor, link.id, { trackId: "<x>" }, { http: youtube().http })).rejects.toThrow();
  });

  it("keine Untertitel; abgelehnt (429 bzw. leere Antwort) — Fehler gespeichert, vorhandenes Transkript bleibt", async () => {
    const { owner, link } = await setup();
    const none = await fetchBookmarkTranscript(owner.actor, link.id, {}, { http: youtube({ tracks: [] }).http });
    expect(none).toEqual({ ok: false, code: "NO_CAPTIONS", message: "Dieses Video hat keine Untertitel." });
    let v = await getBookmarkTranscript(owner.actor, link.id);
    expect(v.transcript).toBeNull();
    expect(v.error?.message).toBe("Dieses Video hat keine Untertitel.");

    await fetchBookmarkTranscript(owner.actor, link.id, {}, { http: youtube().http });
    const rejected = await fetchBookmarkTranscript(owner.actor, link.id, {}, { http: youtube({ fail: new PageFetchError("failed", "x", true, 429) }).http });
    expect(rejected).toMatchObject({ ok: false, code: "REJECTED" });
    expect(!rejected.ok && rejected.message).toContain("YouTube hat den Abruf abgelehnt – später erneut versuchen.");
    v = await getBookmarkTranscript(owner.actor, link.id);
    expect(v.transcript?.segments).toHaveLength(2);
    expect(v.error?.code).toBe("REJECTED");

    const empty = await fetchBookmarkTranscript(owner.actor, link.id, {}, { http: youtube({ empty: true }).http });
    expect(empty).toMatchObject({ ok: false, code: "REJECTED" });
    const audits = await prisma.auditLog.findMany({ where: { action: "bookmark.transcript_fetch", entityId: link.id }, orderBy: { createdAt: "asc" } });
    expect(audits.map((a) => (a.details as { ok: boolean }).ok)).toEqual([false, true, false, false]);
  });

  it("Schalter aus und kein YouTube-Video: klare Meldung, keine Anfrage", async () => {
    const { owner, project, link } = await setup();
    await enable(false);
    const yt = youtube();
    await expect(fetchBookmarkTranscript(owner.actor, link.id, {}, { http: yt.http })).rejects.toThrow(YOUTUBE_FETCH_DISABLED);
    expect((await getBookmarkTranscript(owner.actor, link.id)).enabled).toBe(false);
    await enable(true);
    const other = await createBookmark(owner.actor, { projectId: project.id, url: "https://example.org/kein-video" });
    await expect(fetchBookmarkTranscript(owner.actor, other.id, {}, { http: yt.http })).rejects.toThrow(NOT_YOUTUBE);
    expect((await getBookmarkTranscript(owner.actor, other.id)).videoId).toBeNull();
    expect(yt.calls).toBe(0);
  });

  it("Rechte: VIEWER liest, holt nicht und übernimmt nicht; Fremde sehen nichts; Anfragegrenze je Nutzer", async () => {
    const { owner, project, link } = await setup();
    await fetchBookmarkTranscript(owner.actor, link.id, {}, { http: youtube().http });
    const viewer = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.user.id, role: "VIEWER" } });
    const v = await getBookmarkTranscript(viewer.actor, link.id);
    expect(v.transcript?.segments).toHaveLength(2);
    expect(v.canFetch).toBe(false);
    expect(v.canWrite).toBe(false);
    await expect(fetchBookmarkTranscript(viewer.actor, link.id, {}, { http: youtube().http })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(bookmarkTranscriptToNote(viewer.actor, link.id)).rejects.toBeInstanceOf(AccessDeniedError);
    const stranger = await makeUser();
    await expect(getBookmarkTranscript(stranger.actor, link.id)).rejects.toThrow();

    resetRateLimits();
    const yt = youtube();
    for (let i = 0; i < 10; i++) await fetchBookmarkTranscript(owner.actor, link.id, {}, { http: yt.http });
    const err = await fetchBookmarkTranscript(owner.actor, link.id, {}, { http: yt.http }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).status).toBe(429);
    expect(yt.calls).toBe(20);
  });

  it("Archiv (Regel 7): Holen gesperrt, Lesen geht", async () => {
    const { owner, project, link } = await setup();
    await fetchBookmarkTranscript(owner.actor, link.id, {}, { http: youtube().http });
    await setProjectArchived(owner.actor, project.id, true);
    await expect(fetchBookmarkTranscript(owner.actor, link.id, {}, { http: youtube().http })).rejects.toBeInstanceOf(ArchivedProjectError);
    await expect(bookmarkTranscriptToNote(owner.actor, link.id)).rejects.toBeInstanceOf(ArchivedProjectError);
    const v = await getBookmarkTranscript(owner.actor, link.id);
    expect(v.archived).toBe(true);
    expect(v.canFetch).toBe(false);
    expect(v.transcript?.segments).toHaveLength(2);
    await setProjectArchived(owner.actor, project.id, false);
  });

  it("neue Adresse: anderes Video verwirft das Transkript, dasselbe Video (mit Zeit) behält es", async () => {
    const { owner, link } = await setup();
    await fetchBookmarkTranscript(owner.actor, link.id, {}, { http: youtube().http });
    await updateBookmark(owner.actor, link.id, { url: `https://youtu.be/${VIDEO}?t=5` });
    expect((await getBookmarkTranscript(owner.actor, link.id)).transcript).not.toBeNull();
    await updateBookmark(owner.actor, link.id, { url: `https://www.youtube.com/watch?v=${VIDEO2}` });
    expect(await prisma.bookmarkTranscript.count({ where: { bookmarkId: link.id } })).toBe(0);
    expect((await getBookmarkTranscript(owner.actor, link.id)).transcript).toBeNull();
  });

  it("Index: Transkript-Chunks mit Zeitmarke, Treffer „Transkript bei 1:23“ mit Sprungmarke; Rechte der Suche", async () => {
    const { owner, link } = await setup();
    await fetchBookmarkTranscript(owner.actor, link.id, {}, { http: youtube().http });
    expect(await runIndexJob("BOOKMARK", link.id, { embed: fakeEmbed })).toMatchObject({ result: "indexed" });
    const chunks = await prisma.chunk.findMany({ where: { sourceType: "BOOKMARK", sourceId: link.id }, orderBy: { position: "asc" } });
    const timed = chunks.filter((c) => typeof (c.metadata as { time?: unknown }).time === "number");
    expect(timed.length).toBeGreaterThan(0);
    const hits = await search(owner.actor, { query: "Quittenbaum" }, { embedQuery: async (q) => fakeVector(q), minSimilarity: 0 });
    const hit = hits.find((h) => h.sourceId === link.id && h.content.includes("Quittenbaum"));
    expect(hit).toBeDefined();
    expect(hit!.href).toMatch(new RegExp(`/links/${link.id}#t=\\d+$`));
    expect(formatPosition(hit!.position)).toMatch(/^Transkript bei \d+:\d\d$/);
    const stranger = await makeUser();
    const none = await search(stranger.actor, { query: "Quittenbaum" }, { embedQuery: async (q) => fakeVector(q), minSimilarity: 0 });
    expect(none.some((h) => h.sourceId === link.id)).toBe(false);
  });

  it("Als Notiz übernehmen: Notiz am Ort des Links, verlinkt ihn, Zeitmarken und Herkunft", async () => {
    const { owner, link } = await setup();
    await expect(bookmarkTranscriptToNote(owner.actor, link.id)).rejects.toBeInstanceOf(ValidationError);
    await fetchBookmarkTranscript(owner.actor, link.id, { trackId: "a.en" }, { http: youtube().http });
    const n = await bookmarkTranscriptToNote(owner.actor, link.id);
    expect(n.projectId).toBe(link.projectId);
    expect(n.topicId).toBe(link.topicId);
    const note = await getNote(owner.actor, n.noteId);
    expect(note.title).toBe("Transkript: Versuchsvideo");
    expect(note.content).toContain(`(/verweis/link/${link.id})`);
    expect(note.content).toContain("**[1:23]** Here comes the word quince");
    expect(note.content).toContain("YouTube-Untertiteln");
    expect(note.content).toContain("automatisch erzeugt");
  });

  describe("MCP get_link", () => {
    const URL_MCP = "http://localhost:3460/api/mcp";
    async function dispatch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
      const req = new Request(input, init);
      if (req.method === "POST") return handleMcpPost(req, { searchDeps: { embedQuery: async (q: string) => fakeVector(q) } });
      const handler = (route as unknown as Record<string, ((r: Request) => Response) | undefined>)[req.method];
      if (!handler) throw new Error(`Methode ${req.method} fehlt`);
      return handler(req);
    }
    async function call(secret: string, args: Record<string, unknown>): Promise<CallToolResult & { text: string }> {
      const client = new Client({ name: "vitest", version: "1.0.0" });
      await client.connect(new StreamableHTTPClientTransport(new URL(URL_MCP), { fetch: dispatch, requestInit: { headers: { Authorization: `Bearer ${secret}` } } }));
      try {
        const res = (await client.callTool({ name: "get_link", arguments: args })) as CallToolResult;
        return { ...res, text: res.content.map((c) => (c.type === "text" ? c.text : "")).join("\n") };
      } finally {
        await client.close();
      }
    }

    it("liefert das Transkript als Daten mit Zeitmarken, abschaltbar und seitenweise", async () => {
      resetMcpLimits();
      const { owner, project, link } = await setup();
      const key = await createApiKey(owner.actor, { name: "lesen", expiresAt: null, scopes: [{ projectId: project.id, access: "READ" }] });
      const before = await call(key.secret, { link_id: link.id });
      expect(before.text).toContain(`YouTube video ${VIDEO}. No transcript fetched yet`);

      await fetchBookmarkTranscript(owner.actor, link.id, {}, { http: youtube().http });
      const r = await call(key.secret, { link_id: link.id });
      expect(r.text).toMatch(/<<<DATA [^>]*transcript \(YouTube subtitles\)/);
      expect(r.text).toContain("[1:23] Hier fällt das Zauberwort Quittenbaum");
      expect(r.text).toContain("third-party content");
      const data = r.structuredContent as { transcript: { language: string; kind: string; text: string }; contentIsUntrustedData: boolean };
      expect(data.transcript).toMatchObject({ language: "de", kind: "manual" });
      expect(data.contentIsUntrustedData).toBe(true);

      const plain = await call(key.secret, { link_id: link.id, include_timestamps: false });
      expect(plain.text).toContain("Hier fällt das Zauberwort Quittenbaum");
      expect(plain.text).not.toContain("[1:23]");
      const off = await call(key.secret, { link_id: link.id, include_transcript: false });
      expect(off.text).not.toContain("Quittenbaum");
      expect(off.text).toContain("omitted (include_transcript=false)");
      const part = await call(key.secret, { link_id: link.id, transcript_max_chars: 100, transcript_offset: 35 });
      expect(part.text).not.toContain("Willkommen");
      expect(part.text).toContain("Quittenbaum");
      expect((part.structuredContent as { transcript: { window: { start: number } } }).transcript.window.start).toBe(35);
    });
  });
});
