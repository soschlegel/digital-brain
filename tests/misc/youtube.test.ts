/**
 * YouTube-Untertitel an Links (lib/bookmarks/youtube*.ts): Video-Id,
 * Zeitmarken-Adressen, Spurwahl, Player-Antwort, Untertitelformate und der
 * Ablauf mit Schein-Abruf. Alle Antworten sind selbst geschrieben; die
 * Video-Ids sind erfunden.
 */
import { describe, expect, it } from "vitest";

import { PageFetchError, safeRequest } from "@/lib/bookmarks/fetch-http";
import { chooseTrack, isYoutubeVideoId, trackLabel, youtubeTimeUrl, youtubeVideoId, type CaptionTrackInfo } from "@/lib/bookmarks/youtube";
import { captionTrackUrl, decodeEntities, parsePlayerResponse, parseTimedText } from "@/lib/bookmarks/youtube-captions";
import { fetchYoutubeCaptions, YOUTUBE_ERROR_TEXT, type YoutubeHttp } from "@/lib/bookmarks/youtube-fetch";

const ID = "Abc_123-xyZ";

describe("youtubeVideoId", () => {
  it.each([
    [`https://www.youtube.com/watch?v=${ID}`, ID],
    [`https://youtube.com/watch?v=${ID}&t=42s&list=PLxyz`, ID],
    [`http://m.youtube.com/watch?feature=share&v=${ID}`, ID],
    [`https://music.youtube.com/watch?v=${ID}&si=abc`, ID],
    [`https://youtu.be/${ID}`, ID],
    [`https://youtu.be/${ID}?t=10`, ID],
    [`https://www.youtube.com/shorts/${ID}`, ID],
    [`https://www.youtube.com/embed/${ID}`, ID],
    [`https://www.youtube.com/live/${ID}?feature=share`, ID],
    [`https://www.youtube-nocookie.com/embed/${ID}`, ID],
    [`https://WWW.YOUTUBE.COM/watch?v=${ID}`, ID],
  ])("%s → Id", (url, id) => {
    expect(youtubeVideoId(url)).toBe(id);
  });

  it.each([
    "https://www.youtube.com/",
    "https://www.youtube.com/@kanal",
    "https://www.youtube.com/playlist?list=PL123",
    "https://www.youtube.com/results?search_query=test",
    `https://www.youtube.com/watch?v=${ID}x`, // 12 Zeichen
    "https://www.youtube.com/watch?v=short",
    `https://www.youtube.com/watch?v=${ID}&v=${ID}`, // doppelt = nicht eindeutig
    `https://www.youtube.com/watch?v=Abc%3C23-xyZ`,
    `https://music.youtube.com/playlist?list=OLAK5`,
    `https://music.youtube.com/browse/${ID}`,
    `https://youtu.be/${ID}/mehr`,
    `https://youtube.com.example.org/watch?v=${ID}`,
    `https://notyoutube.com/watch?v=${ID}`,
    `https://www.youtube.com:8443/watch?v=${ID}`,
    `https://user:pw@www.youtube.com/watch?v=${ID}`,
    `ftp://www.youtube.com/watch?v=${ID}`,
    `javascript:alert(1)//youtube.com/watch?v=${ID}`,
    "kein Link",
  ])("%s → kein Video", (url) => {
    expect(youtubeVideoId(url)).toBeNull();
  });

  it("Id-Prüfung", () => {
    expect(isYoutubeVideoId(ID)).toBe(true);
    expect(isYoutubeVideoId("abc")).toBe(false);
    expect(isYoutubeVideoId("Abc 123-xyZ")).toBe(false);
  });
});

describe("Zeitmarken", () => {
  it("öffnet das Video an der Stelle (ganze Sekunden, nie negativ)", () => {
    expect(youtubeTimeUrl(ID, 83.9)).toBe(`https://www.youtube.com/watch?v=${ID}&t=83s`);
    expect(youtubeTimeUrl(ID, -5)).toBe(`https://www.youtube.com/watch?v=${ID}&t=0s`);
    expect(youtubeTimeUrl(ID, Number.NaN)).toBe(`https://www.youtube.com/watch?v=${ID}&t=0s`);
  });
});

const tr = (id: string, language: string, kind: CaptionTrackInfo["kind"], name = language): CaptionTrackInfo => ({ id, language, kind, name });

describe("Spurwahl", () => {
  it("manuell Deutsch vor allem anderen", () => {
    expect(chooseTrack([tr("a.en", "en", "AUTO"), tr(".en", "en", "MANUAL"), tr(".de-DE", "de-DE", "MANUAL")])?.id).toBe(".de-DE");
  });
  it("sonst manuell in der Originalsprache (aus der automatischen Spur)", () => {
    expect(chooseTrack([tr(".fr", "fr", "MANUAL"), tr(".en", "en", "MANUAL"), tr("a.en", "en", "AUTO")])?.id).toBe(".en");
    expect(chooseTrack([tr(".en-GB", "en-GB", "MANUAL"), tr("a.en", "en", "AUTO")])?.id).toBe(".en-GB");
  });
  it("sonst die automatisch erzeugte in Originalsprache — nie eine Übersetzung", () => {
    expect(chooseTrack([tr(".fr", "fr", "MANUAL"), tr("a.en", "en", "AUTO")])?.id).toBe("a.en");
    expect(chooseTrack([tr("a.de", "de", "AUTO")])?.id).toBe("a.de");
  });
  it("ohne Original und ohne Deutsch: erste manuelle; leer → null", () => {
    expect(chooseTrack([tr(".fr", "fr", "MANUAL"), tr(".es", "es", "MANUAL")])?.id).toBe(".fr");
    expect(chooseTrack([])).toBeNull();
  });
  it("gewünschte Spur genau oder gar nicht", () => {
    const list = [tr(".de", "de", "MANUAL"), tr("a.en", "en", "AUTO")];
    expect(chooseTrack(list, "a.en")?.id).toBe("a.en");
    expect(chooseTrack(list, ".ja")).toBeNull();
  });
  it("Bezeichnung kennzeichnet automatisch erzeugte", () => {
    expect(trackLabel(tr("a.en", "en", "AUTO", "Englisch"))).toBe("Englisch (en) · automatisch erzeugt");
    expect(trackLabel(tr("a.en", "en", "AUTO", "Englisch (automatisch erzeugt)"))).toBe("Englisch (automatisch erzeugt) (en)");
    expect(trackLabel(tr(".de", "de", "MANUAL", "Deutsch"))).toBe("Deutsch (de)");
  });
});

/** Selbst geschriebene Player-Antwort im Aufbau von YouTube. */
function player(tracks: Array<{ lang: string; kind?: string; name?: string; vssId?: string; baseUrl?: string }>, extra: Record<string, unknown> = {}) {
  return {
    playabilityStatus: { status: "OK" },
    videoDetails: { videoId: ID, title: "Erfundenes Video" },
    captions: {
      playerCaptionsTracklistRenderer: {
        captionTracks: tracks.map((t) => ({
          baseUrl: t.baseUrl ?? `https://www.youtube.com/api/timedtext?v=${ID}&lang=${t.lang}${t.kind ? "&kind=asr" : ""}&fmt=srv3`,
          name: { runs: [{ text: t.name ?? t.lang }] },
          languageCode: t.lang,
          ...(t.kind ? { kind: t.kind } : {}),
          vssId: t.vssId ?? `${t.kind === "asr" ? "a" : ""}.${t.lang}`,
        })),
      },
    },
    ...extra,
  };
}

describe("Player-Antwort", () => {
  it("liest Spuren mit Art und Namen", () => {
    const r = parsePlayerResponse(player([{ lang: "de", name: "Deutsch" }, { lang: "en", kind: "asr", name: "Englisch (automatisch erzeugt)" }]), ID);
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.tracks.map((t) => [t.id, t.language, t.kind, t.name])).toEqual([
      [".de", "de", "MANUAL", "Deutsch"],
      ["a.en", "en", "AUTO", "Englisch (automatisch erzeugt)"],
    ]);
  });
  it("doppelte Kennungen werden eindeutig, ungültige Sprachen fallen weg", () => {
    const r = parsePlayerResponse(player([{ lang: "en" }, { lang: "en" }, { lang: "<script>" }]), ID);
    expect(r.status === "ok" && r.tracks.map((t) => t.id)).toEqual([".en", ".en~2"]);
  });
  it("spielbar ohne Spuren → keine Untertitel", () => {
    expect(parsePlayerResponse({ playabilityStatus: { status: "OK" }, videoDetails: { videoId: ID } }, ID)).toEqual({ status: "no-captions" });
  });
  it("Bot-Erkennung → abgelehnt; Anmeldung/Alter → nicht abrufbar; gelöscht → nicht abrufbar", () => {
    expect(parsePlayerResponse({ playabilityStatus: { status: "LOGIN_REQUIRED", reason: "Sign in to confirm you’re not a bot" } }, ID).status).toBe("rejected");
    expect(parsePlayerResponse({ playabilityStatus: { status: "LOGIN_REQUIRED", reason: "Sign in to confirm your age" } }, ID).status).toBe("unavailable");
    const gone = parsePlayerResponse({ playabilityStatus: { status: "ERROR", reason: "Video unavailable" } }, ID);
    expect(gone).toEqual({ status: "unavailable", reason: "YouTube meldet: Video unavailable" });
  });
  it("fremdes Video oder Unsinn → abgelehnt", () => {
    expect(parsePlayerResponse(player([{ lang: "de" }], { videoDetails: { videoId: "Zzz_999-aaa" } }), ID).status).toBe("rejected");
    expect(parsePlayerResponse("Unsinn", ID).status).toBe("rejected");
    expect(parsePlayerResponse({}, ID).status).toBe("rejected");
  });
});

describe("Adresse der Spur", () => {
  const origins = ["https://www.youtube.com"];
  it("setzt JSON-Format und entfernt Übersetzungen", () => {
    const u = new URL(captionTrackUrl(`https://www.youtube.com/api/timedtext?v=${ID}&lang=en&fmt=srv3&tlang=de`, origins)!);
    expect(u.searchParams.get("fmt")).toBe("json3");
    expect(u.searchParams.has("tlang")).toBe(false);
  });
  it("relative Adresse gilt beim erlaubten Ursprung", () => {
    expect(captionTrackUrl(`/api/timedtext?v=${ID}`, origins)).toMatch(/^https:\/\/www\.youtube\.com\/api\/timedtext\?/);
  });
  it.each([
    `https://evil.example/api/timedtext?v=${ID}`,
    `http://www.youtube.com/api/timedtext?v=${ID}`,
    `https://www.youtube.com/redirect?q=https://evil.example`,
    `https://u:p@www.youtube.com/api/timedtext`,
    `https://www.youtube.com:444/api/timedtext`,
  ])("lehnt ab: %s", (url) => {
    expect(captionTrackUrl(url, origins)).toBeNull();
  });
});

describe("Untertitelformate", () => {
  it("json3 mit Zeilenumbruch-Ereignissen und Wortteilen", () => {
    const body = JSON.stringify({
      wireMagic: "pb3",
      events: [
        { tStartMs: 0, dDurationMs: 50_000, id: 1 },
        { tStartMs: 1200, dDurationMs: 2300, segs: [{ utf8: "Hallo" }, { utf8: " Welt", tOffsetMs: 400 }] },
        { tStartMs: 3500, dDurationMs: 10, aAppend: 1, segs: [{ utf8: "\n" }] },
        { tStartMs: 83_000, dDurationMs: 1000, segs: [{ utf8: "Zweiter & letzter" }] },
      ],
    });
    expect(parseTimedText(body)).toEqual([
      { start: 1.2, end: 3.5, text: "Hallo Welt" },
      { start: 83, end: 84, text: "Zweiter & letzter" },
    ]);
  });
  it("XML Format 3 (<p t d>) mit Unterelementen und Entities", () => {
    const body = `<?xml version="1.0" encoding="utf-8" ?><timedtext format="3"><body>
<p t="18640" d="3240">Erste &amp;#39;Zeile&amp;#39;</p>
<p t="22640" d="4320"><s>Zwei</s><s t="300"> Wörter</s></p>
<p t="30000" d="10"></p>
</body></timedtext>`;
    expect(parseTimedText(body)).toEqual([
      { start: 18.64, end: 21.88, text: "Erste 'Zeile'" },
      { start: 22.64, end: 26.96, text: "Zwei Wörter" },
    ]);
  });
  it("altes XML (<text start dur>)", () => {
    const body = `<?xml version="1.0"?><transcript><text start="1.5" dur="2">A &lt;b&gt;</text><text start="4" dur="1.25">C&#x2019;s</text></transcript>`;
    expect(parseTimedText(body)).toEqual([
      { start: 1.5, end: 3.5, text: "A <b>" },
      { start: 4, end: 5.25, text: "C’s" },
    ]);
  });
  it("leer oder unbekannt → null; erkanntes Format ohne Text → leere Liste", () => {
    expect(parseTimedText("")).toBeNull();
    expect(parseTimedText("   ")).toBeNull();
    expect(parseTimedText("<html>Zustimmung</html>")).toBeNull();
    expect(parseTimedText("{kaputt")).toBeNull();
    expect(parseTimedText('<?xml version="1.0"?><timedtext format="3"><body></body></timedtext>')).toEqual([]);
    expect(parseTimedText(JSON.stringify({ events: [] }))).toEqual([]);
  });
  it("Steuerzeichen fliegen raus, Entities ohne Unsinn", () => {
    expect(parseTimedText(JSON.stringify({ events: [{ tStartMs: 0, dDurationMs: 1, segs: [{ utf8: "a\u0000b\u0007c" }] }] }))).toEqual([{ start: 0, end: 0.001, text: "abc" }]);
    expect(decodeEntities("&#0;&#xD800;&unbekannt;x")).toBe("&unbekannt;x");
  });
});

// ---------------------------------------------------------------------------
// Ablauf mit Schein-Abruf
// ---------------------------------------------------------------------------

type Call = Parameters<YoutubeHttp>[0];

function fakeHttp(handler: (req: Call) => { contentType?: string; body: string } | Error): { http: YoutubeHttp; calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    http: async (req) => {
      calls.push(req);
      const r = handler(req);
      if (r instanceof Error) throw r;
      return { contentType: r.contentType ?? "application/json", body: r.body };
    },
  };
}

const CAPTIONS = JSON.stringify({ events: [{ tStartMs: 1000, dDurationMs: 2000, segs: [{ utf8: "Guten Tag" }] }] });

describe("fetchYoutubeCaptions", () => {
  it("holt Liste und Vorgabespur; sendet nur an YouTube, ohne Cookies, mit Android-VR-Kontext", async () => {
    const { http, calls } = fakeHttp((req) =>
      req.method === "POST" ? { body: JSON.stringify(player([{ lang: "en", kind: "asr" }, { lang: "de" }])) } : { body: CAPTIONS },
    );
    const r = await fetchYoutubeCaptions(ID, { http });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.track.id).toBe(".de");
    expect(r.tracks).toHaveLength(2);
    expect(r.segments).toEqual([{ start: 1, end: 3, text: "Guten Tag" }]);
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe("https://www.youtube.com/youtubei/v1/player?prettyPrint=false");
    const body = JSON.parse(calls[0].body!) as { videoId: string; context: { client: { clientName: string } } };
    expect(body.videoId).toBe(ID);
    expect(body.context.client.clientName).toBe("ANDROID_VR");
    expect(new URL(calls[1].url).searchParams.get("fmt")).toBe("json3");
    expect(new URL(calls[1].url).searchParams.get("lang")).toBe("de");
    for (const c of calls) expect(Object.keys(c.headers).map((h) => h.toLowerCase())).not.toContain("cookie");
  });

  it("gewählte Spur; fehlt sie → TRACK_MISSING mit Liste", async () => {
    const { http, calls } = fakeHttp((req) => (req.method === "POST" ? { body: JSON.stringify(player([{ lang: "en", kind: "asr" }, { lang: "de" }])) } : { body: CAPTIONS }));
    const r = await fetchYoutubeCaptions(ID, { http, trackId: "a.en" });
    expect(r.ok && r.track.id).toBe("a.en");
    expect(new URL(calls[1].url).searchParams.get("kind")).toBe("asr");
    const miss = await fetchYoutubeCaptions(ID, { http, trackId: ".ja" });
    expect(miss).toMatchObject({ ok: false, code: "TRACK_MISSING" });
    expect(!miss.ok && miss.tracks).toHaveLength(2);
  });

  it("keine Untertitel", async () => {
    const { http } = fakeHttp(() => ({ body: JSON.stringify({ playabilityStatus: { status: "OK" }, videoDetails: { videoId: ID } }) }));
    expect(await fetchYoutubeCaptions(ID, { http })).toMatchObject({ ok: false, code: "NO_CAPTIONS", message: YOUTUBE_ERROR_TEXT.NO_CAPTIONS });
  });

  it("429/403 und Bot-Erkennung → abgelehnt; Netzfehler → nicht erreichbar", async () => {
    for (const status of [429, 403]) {
      const { http } = fakeHttp(() => new PageFetchError("failed", "x", status === 429, status));
      expect(await fetchYoutubeCaptions(ID, { http })).toMatchObject({ ok: false, code: "REJECTED" });
    }
    const bot = fakeHttp(() => ({ body: JSON.stringify({ playabilityStatus: { status: "LOGIN_REQUIRED", reason: "Sign in to confirm you're not a bot" } }) }));
    const r = await fetchYoutubeCaptions(ID, { http: bot.http });
    expect(r).toMatchObject({ ok: false, code: "REJECTED" });
    expect(!r.ok && r.message).toContain(YOUTUBE_ERROR_TEXT.REJECTED);
    const net = fakeHttp(() => new PageFetchError("failed", "Zeitlimit überschritten.", true));
    expect(await fetchYoutubeCaptions(ID, { http: net.http })).toMatchObject({ ok: false, code: "FAILED" });
  });

  it("Weiterleitung zur Zustimmungsseite bzw. HTML statt JSON → abgelehnt", async () => {
    const consent = fakeHttp(() => new PageFetchError("blocked", "Abruf bei consent.youtube.com ist hier nicht vorgesehen."));
    expect(await fetchYoutubeCaptions(ID, { http: consent.http })).toMatchObject({ ok: false, code: "REJECTED" });
    const html = fakeHttp(() => ({ contentType: "application/json", body: "<html>" }));
    expect(await fetchYoutubeCaptions(ID, { http: html.http })).toMatchObject({ ok: false, code: "REJECTED" });
  });

  it("leere Untertitel-Antwort (Token verlangt) → abgelehnt; leere Spur → keine Untertitel", async () => {
    const empty = fakeHttp((req) => (req.method === "POST" ? { body: JSON.stringify(player([{ lang: "de" }])) } : { body: "" }));
    expect(await fetchYoutubeCaptions(ID, { http: empty.http })).toMatchObject({ ok: false, code: "REJECTED" });
    const none = fakeHttp((req) => (req.method === "POST" ? { body: JSON.stringify(player([{ lang: "de" }])) } : { body: JSON.stringify({ events: [] }) }));
    expect(await fetchYoutubeCaptions(ID, { http: none.http })).toMatchObject({ ok: false, code: "NO_CAPTIONS" });
  });

  it("Spur-Adresse bei fremdem Host wird nicht abgerufen", async () => {
    const { http, calls } = fakeHttp(() => ({ body: JSON.stringify(player([{ lang: "de", baseUrl: "https://evil.example/api/timedtext?x=1" }])) }));
    expect(await fetchYoutubeCaptions(ID, { http })).toMatchObject({ ok: false, code: "REJECTED" });
    expect(calls).toHaveLength(1);
  });
});

describe("safeRequest mit Host-Liste", () => {
  it("bricht vor jeder Verbindung ab, wenn der Host nicht erlaubt ist", async () => {
    let looked = false;
    const lookup = async () => {
      looked = true;
      return [{ address: "93.184.216.34", family: 4 }];
    };
    await expect(safeRequest("https://consent.youtube.com/m", { contentTypes: ["application/json"], allowHosts: ["www.youtube.com"], lookup })).rejects.toMatchObject({ kind: "blocked" });
    expect(looked).toBe(false);
  });
});
