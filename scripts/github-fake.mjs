// Schein-GitHub-API für die E2E-Tests der Sicherung nach GitHub
// (lib/github-backup/api.ts). Die App spricht sie nur an, wenn
// GITHUB_BACKUP_TEST_API_URL genau auf sie zeigt UND die Datenbank auf
// _e2e/_test endet (lib/github-backup/config.ts) — kein Netzverkehr zu GitHub.
//
//   GET /repos/<besitzer>/<name>  (Authorization: Bearer <token> Pflicht)
//     Besitzer beginnt mit …
//       „oeffentlich“  → 200, private: false
//       „lesend“       → 200, private: true, permissions.push: false
//       „fehlt“        → 404
//       sonst          → 200, private: true, permissions.push: true
//   Ohne Authorization → 401.
import http from "node:http";

export async function startGithubFake() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const send = (status, obj) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(obj));
    };
    const m = /^\/repos\/([^/]+)\/([^/]+)$/.exec(url.pathname);
    if (req.method !== "GET" || !m) return send(404, { message: "Not Found" });
    if (!/^Bearer \S+$/.test(req.headers.authorization ?? "")) return send(401, { message: "Requires authentication" });
    const owner = decodeURIComponent(m[1]);
    const name = decodeURIComponent(m[2]);
    if (owner.startsWith("fehlt")) return send(404, { message: "Not Found" });
    const isPublic = owner.startsWith("oeffentlich");
    const push = !owner.startsWith("lesend");
    return send(200, { full_name: `${owner}/${name}`, private: !isPublic, archived: false, default_branch: "main", permissions: { admin: false, push, pull: true } });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise((resolve) => server.close(resolve)) };
}
