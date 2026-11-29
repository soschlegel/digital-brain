// Lokale Zielseiten für den E2E-Test „Links abrufen“ — NUR für Tests. Die App
// ruft diesen Server nur ab, wenn BOOKMARK_FETCH_TEST_ORIGIN genau auf ihn
// zeigt UND die Datenbank auf _e2e/_test endet (lib/bookmarks/fetch-http.ts).
//
//   GET /artikel.html     HTML-Seite mit Titel, Beschreibung und einem Wort,
//                         das nur auf der Seite steht (Suche in E2E)
//   GET /umleitung        302 auf eine interne Adresse (muss blockiert werden)
//   GET /bild.png         Inhaltstyp, der nicht ausgewertet wird
import { createServer } from "node:http";

const ARTICLE = `<!doctype html>
<html lang="de"><head><meta charset="utf-8">
<title>Pflegeanleitung für Zimmerfarne</title>
<meta name="description" content="Wie Zimmerfarne gesund bleiben.">
<script>document.title = "nicht ausführen";</script>
<style>body { font-family: sans-serif; }</style>
</head><body>
<nav><a href="/">Startseite</a></nav>
<main>
<h1>Zimmerfarne richtig pflegen</h1>
<p>Farne mögen hohe Luftfeuchtigkeit. Das Stichwort Schachtelhalmwedel steht nur auf dieser Seite.</p>
<p>Gießen Sie regelmäßig, aber ohne Staunässe. Ein heller Platz ohne direkte Sonne ist ideal.</p>
<p>Im Winter genügt weniger Wasser; die Blätter freuen sich über gelegentliches Besprühen.</p>
</main>
<footer>Impressum der Beispielseite</footer>
</body></html>`;

export async function startLinkTargetFake(port = 0) {
  const server = createServer((req, res) => {
    const path = (req.url ?? "/").split("?")[0];
    if (path === "/artikel.html") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(ARTICLE);
      return;
    }
    if (path === "/umleitung") {
      res.writeHead(302, { Location: "http://10.0.0.1/intern" });
      res.end();
      return;
    }
    if (path === "/bild.png") {
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      return;
    }
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("nicht gefunden");
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  const addr = server.address();
  return {
    url: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
