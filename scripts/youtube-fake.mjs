// Schein-YouTube für den E2E-Test „YouTube-Untertitel als Transkript“ — NUR
// für Tests. Die App fragt ihn nur, wenn YOUTUBE_TEST_ORIGIN genau auf ihn
// zeigt UND die Datenbank auf _e2e/_test endet (lib/bookmarks/youtube-fetch.ts).
// Die Video-Ids sind erfunden.
//
//   POST /youtubei/v1/player   Player-Antwort je Video-Id:
//        E2eVideo001  Spuren Deutsch (manuell) und Englisch (automatisch)
//        E2eNoCaps01  spielbar, ohne Untertitel
//        E2eBlocked1  Status 429 (abgelehnt)
//   GET  /api/timedtext?lang=  Untertitel im JSON-Format (json3)
import { createServer } from "node:http";

const CAPTIONS = {
  de: [
    [0, "Willkommen zu diesem Versuch"],
    [83, "Jetzt kommt das Wort Pfirsichblütenhonig"],
    [125, "Danke fürs Zuschauen"],
  ],
  en: [
    [0, "Welcome to this test"],
    [83, "Here comes the word peach blossom honey"],
  ],
};

export async function startYoutubeFake(port = 0) {
  let origin = "";
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", origin);
    if (req.method === "POST" && url.pathname === "/youtubei/v1/player") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        let videoId = "";
        try {
          videoId = JSON.parse(body).videoId ?? "";
        } catch {
          // leer = unbekannt
        }
        if (videoId === "E2eBlocked1") {
          res.writeHead(429, { "Content-Type": "application/json" });
          res.end("{}");
          return;
        }
        const tracks =
          videoId === "E2eVideo001"
            ? [
                { baseUrl: `${origin}/api/timedtext?v=${videoId}&lang=de&fmt=srv3`, name: { runs: [{ text: "Deutsch" }] }, languageCode: "de", vssId: ".de" },
                { baseUrl: `${origin}/api/timedtext?v=${videoId}&lang=en&kind=asr&fmt=srv3`, name: { runs: [{ text: "Englisch (automatisch erzeugt)" }] }, languageCode: "en", kind: "asr", vssId: "a.en" },
              ]
            : [];
        res.writeHead(200, { "Content-Type": "application/json; charset=UTF-8" });
        res.end(
          JSON.stringify({
            playabilityStatus: { status: "OK" },
            videoDetails: { videoId, title: "Schein-Video" },
            ...(tracks.length ? { captions: { playerCaptionsTracklistRenderer: { captionTracks: tracks } } } : {}),
          }),
        );
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/timedtext") {
      const lines = CAPTIONS[url.searchParams.get("lang") ?? ""] ?? [];
      res.writeHead(200, { "Content-Type": "application/json; charset=UTF-8" });
      res.end(JSON.stringify({ wireMagic: "pb3", events: lines.map(([s, t]) => ({ tStartMs: s * 1000, dDurationMs: 3000, segs: [{ utf8: t }] })) }));
      return;
    }
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("nicht gefunden");
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  return {
    url: origin,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
