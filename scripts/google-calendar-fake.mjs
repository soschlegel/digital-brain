// Schein-Server für Google OAuth und die Calendar-API — NUR für Tests
// (Vitest und E2E). Die App spricht ihn nur an, wenn
// GOOGLE_CALENDAR_TEST_BASE_URL gesetzt ist UND die Datenbank auf _e2e/_test
// endet (lib/calendar/google/config.ts).
//
// Nachgebildet (so weit die App es braucht):
//   GET  /o/oauth2/v2/auth       Zustimmung: leitet sofort mit code&state zurück
//                                (oder mit error=access_denied, siehe /_test/mode)
//   POST /token                  authorization_code (prüft PKCE S256, Client,
//                                redirect_uri) und refresh_token
//   POST /revoke                 Token widerrufen
//   GET  /calendar/v3/users/me/calendarList
//   POST /calendar/v3/calendars/:id/events
// Steuerung für Tests: GET /_test/state, POST /_test/reset,
//   POST /_test/mode {deny?, partialScope?, noRefresh?, apiDisabled?, expireAccess?}
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";

const SCOPES = ["https://www.googleapis.com/auth/calendar.calendarlist.readonly", "https://www.googleapis.com/auth/calendar.events"];

function fresh() {
  return {
    codes: new Map(),
    access: new Map(), // token → { refresh, expired }
    refresh: new Map(), // token → { revoked }
    events: [],
    revoked: [],
    requests: [],
    mode: {},
    calendars: [
      { id: "familie@group.calendar.google.com", summary: "Familie", accessRole: "writer" },
      { id: "schein@example.org", summary: "schein@example.org", primary: true, accessRole: "owner" },
    ],
  };
}

export async function startGoogleFake({ port = 0, clientId = "schein-client", clientSecret = "schein-geheimnis" } = {}) {
  let s = fresh();
  const read = (req) =>
    new Promise((resolve) => {
      let b = "";
      req.on("data", (c) => (b += c));
      req.on("end", () => resolve(b));
    });
  const json = (res, status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const token = (p) => randomBytes(p).toString("hex");
  const bearer = (req) => {
    const t = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    const a = t ? s.access.get(t) : undefined;
    if (!a || a.expired || s.refresh.get(a.refresh)?.revoked) return null;
    return a;
  };
  const apiDisabled = (res) =>
    json(res, 403, {
      error: { code: 403, message: "Google Calendar API has not been used in project 1 before or it is disabled.", errors: [{ reason: "accessNotConfigured" }], status: "PERMISSION_DENIED", details: [{ reason: "SERVICE_DISABLED" }] },
    });

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    s.requests.push(`${req.method} ${url.pathname}`);
    try {
      if (req.method === "GET" && url.pathname === "/o/oauth2/v2/auth") {
        const q = url.searchParams;
        const redirect = q.get("redirect_uri");
        if (q.get("client_id") !== clientId || !redirect) return json(res, 400, { error: "invalid_request" });
        const back = new URL(redirect);
        back.searchParams.set("state", q.get("state") ?? "");
        if (s.mode.deny) back.searchParams.set("error", "access_denied");
        else {
          if (q.get("code_challenge_method") !== "S256" || !q.get("code_challenge") || q.get("access_type") !== "offline") return json(res, 400, { error: "invalid_request" });
          const code = token(16);
          const scopes = s.mode.partialScope ? [SCOPES[0]] : q.get("scope").split(" ");
          s.codes.set(code, { challenge: q.get("code_challenge"), redirect, scopes });
          back.searchParams.set("code", code);
        }
        res.writeHead(302, { Location: back.toString() });
        return res.end();
      }
      if (req.method === "POST" && url.pathname === "/token") {
        const f = new URLSearchParams(await read(req));
        if (f.get("client_id") !== clientId || f.get("client_secret") !== clientSecret) return json(res, 401, { error: "invalid_client" });
        if (f.get("grant_type") === "authorization_code") {
          const c = s.codes.get(f.get("code"));
          s.codes.delete(f.get("code"));
          if (!c || c.redirect !== f.get("redirect_uri")) return json(res, 400, { error: "invalid_grant" });
          const challenge = createHash("sha256").update(f.get("code_verifier") ?? "").digest("base64url");
          if (challenge !== c.challenge) return json(res, 400, { error: "invalid_grant", error_description: "PKCE" });
          const refresh = token(20);
          const access = token(20);
          s.refresh.set(refresh, { revoked: false });
          s.access.set(access, { refresh, expired: false });
          return json(res, 200, { access_token: access, expires_in: 3599, token_type: "Bearer", scope: c.scopes.join(" "), ...(s.mode.noRefresh ? {} : { refresh_token: refresh }) });
        }
        if (f.get("grant_type") === "refresh_token") {
          const r = s.refresh.get(f.get("refresh_token"));
          if (!r || r.revoked) return json(res, 400, { error: "invalid_grant", error_description: "Token has been expired or revoked." });
          const access = token(20);
          s.access.set(access, { refresh: f.get("refresh_token"), expired: false });
          return json(res, 200, { access_token: access, expires_in: 3599, token_type: "Bearer", scope: SCOPES.join(" ") });
        }
        return json(res, 400, { error: "unsupported_grant_type" });
      }
      if (req.method === "POST" && url.pathname === "/revoke") {
        const t = new URLSearchParams(await read(req)).get("token");
        const r = s.refresh.get(t);
        if (r) r.revoked = true;
        else if (s.access.has(t)) s.access.get(t).expired = true;
        else return json(res, 400, { error: "invalid_token" });
        s.revoked.push(t);
        return json(res, 200, {});
      }
      if (url.pathname.startsWith("/calendar/v3/")) {
        if (s.mode.apiDisabled) return apiDisabled(res);
        if (!bearer(req)) return json(res, 401, { error: { code: 401, message: "Invalid Credentials", errors: [{ reason: "authError" }] } });
        if (req.method === "GET" && url.pathname === "/calendar/v3/users/me/calendarList") return json(res, 200, { kind: "calendar#calendarList", items: s.calendars });
        const m = /^\/calendar\/v3\/calendars\/([^/]+)\/events$/.exec(url.pathname);
        if (req.method === "POST" && m) {
          const calendarId = decodeURIComponent(m[1]);
          if (!s.calendars.some((c) => c.id === calendarId)) return json(res, 404, { error: { code: 404, message: "Not Found", errors: [{ reason: "notFound" }] } });
          const body = JSON.parse(await read(req));
          const id = token(8);
          s.events.push({ id, calendarId, ...body });
          return json(res, 200, { id, htmlLink: `https://www.google.com/calendar/event?eid=${id}`, ...body });
        }
      }
      if (url.pathname === "/_test/state") return json(res, 200, { events: s.events, revoked: s.revoked, requests: s.requests, mode: s.mode });
      if (req.method === "POST" && url.pathname === "/_test/reset") {
        s = fresh();
        return json(res, 200, {});
      }
      if (req.method === "POST" && url.pathname === "/_test/mode") {
        s.mode = JSON.parse((await read(req)) || "{}");
        if (s.mode.expireAccess) for (const a of s.access.values()) a.expired = true;
        return json(res, 200, s.mode);
      }
      json(res, 404, { error: "not found" });
    } catch (err) {
      json(res, 500, { error: String(err) });
    }
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  const addr = server.address();
  return {
    url: `http://127.0.0.1:${addr.port}`,
    state: () => s,
    setMode: (mode) => {
      s.mode = mode;
      if (mode.expireAccess) for (const a of s.access.values()) a.expired = true;
    },
    reset: () => {
      s = fresh();
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
