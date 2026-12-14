/**
 * Git Smart-HTTP unter `/git/<projekt>/<repo>.git/…` (Andockstelle aus
 * server.ts; roher Datenstrom, vor Next.js).
 *
 * - Nur das Smart-Protokoll: `GET info/refs?service=git-upload-pack|
 *   git-receive-pack`, `POST git-upload-pack`, `POST git-receive-pack`.
 *   Alles andere (dumme Dateizugriffe auf objects/, HEAD …) → 404.
 * - Anmeldung: HTTP Basic, Benutzername beliebig, Passwort = API-Key
 *   (`actorFromApiKey`) oder — beginnt es mit `dbr_` — Zugriffstoken genau
 *   dieses Repos (`actorFromRepoToken`, lib/git/repo-tokens.ts). Ohne oder
 *   mit falschem Key/Token 401 mit `WWW-Authenticate: Basic`. Fehlversuche je
 *   Adresse begrenzt (auth-limit.ts). Sitzungs-Cookies zählen hier nicht
 *   (kein CSRF), MFA betrifft API-Keys und Tokens nicht.
 * - Rechte über lib/access (`requireGitRepoRole`): clone/fetch braucht
 *   Leserecht (VIEWER; Key READ bzw. Token „Lesen“ genügt), push
 *   Schreibrecht (EDITOR; Key WRITE bzw. Token „Schreiben“) und ein eigenes
 *   Repo (HOSTED) — Spiegel lehnen Push mit klarer Meldung ab. Ein
 *   unsichtbares Repo antwortet wie ein nicht vorhandenes (404), ebenso jedes
 *   Repo außer dem eines Tokens.
 * - Ausgeführt wird `git http-backend` (CGI) per spawn; der Pfad zum Repo
 *   entsteht nur aus der Datenbank-Id. Anfrage-Body wird durchgereicht
 *   (auch gzip — http-backend entpackt selbst), Antwort gestreamt.
 * - Nach einem Push: `lastPushedAt`, Standard-Branch nachziehen, Index-Job,
 *   Ereignis "git.pushed", AuditLog.
 */
import type { IncomingMessage, ServerResponse } from "node:http";

import type { Repo } from "@/lib/generated/prisma/client";

import { requireGitRepoRole, type Actor } from "@/lib/access";
import { audit } from "@/lib/audit";
import { positiveIntFromEnv, positiveNumberFromEnv } from "@/lib/env-number";
import { actorFromApiKey } from "@/lib/auth/api-keys";
import { looksLikeRepoToken } from "@/lib/auth/repo-token-format";
import { AccessDeniedError, ArchivedProjectError, NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { requestIndex } from "@/lib/rag/indexing";
import { publish } from "@/lib/realtime/events";

import { clientAddress, FailureLimiter } from "./auth-limit";
import { parseCgiHead, pktLine, PKT_FLUSH } from "./cgi";
import { spawnGit, type GitConfig } from "./exec";
import { repoGitDir, reposRoot } from "./paths";
import { requestPushMirror } from "./push-mirror";
import { actorFromRepoToken } from "./repo-tokens";
import { headBranch, listRefs, repoExists, setHeadBranch } from "./repo-git";

export type GitHttpHandler = (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;

/** Pfadpräfix, das server.ts hierher leitet. */
export const GIT_PATH_PREFIX = "/git/";

export type GitService = "upload-pack" | "receive-pack";

export type GitRoute = {
  projectSlug: string;
  repoSlug: string;
  service: GitService;
  /** advertise = GET info/refs, rpc = POST git-<service>. */
  phase: "advertise" | "rpc";
};

/** Zerlegt Pfad und Anfrage; null = kein erlaubter Smart-HTTP-Aufruf. */
export function parseGitRoute(pathname: string, search: URLSearchParams, method: string | undefined): GitRoute | null {
  if (!pathname.startsWith(GIT_PATH_PREFIX)) return null;
  const segments = pathname.slice(GIT_PATH_PREFIX.length).split("/");
  if (segments.length < 3) return null;
  let projectSlug: string;
  let repoSlug: string;
  try {
    projectSlug = decodeURIComponent(segments[0]);
    repoSlug = decodeURIComponent(segments[1]).replace(/\.git$/i, "").toLowerCase();
  } catch {
    return null;
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(projectSlug) || !/^[a-z0-9][a-z0-9._-]{0,99}$/.test(repoSlug)) return null;
  const rest = segments.slice(2).join("/");
  if (rest === "info/refs" && method === "GET") {
    const service = search.get("service");
    if (service !== "git-upload-pack" && service !== "git-receive-pack") return null; // kein „dummes“ Protokoll
    return { projectSlug, repoSlug, service: service.slice(4) as GitService, phase: "advertise" };
  }
  if (method === "POST" && (rest === "git-upload-pack" || rest === "git-receive-pack")) {
    return { projectSlug, repoSlug, service: rest.slice(4) as GitService, phase: "rpc" };
  }
  return null;
}

/** HTTP Basic → Passwort (= API-Key). Benutzername wird ignoriert. */
export function basicPassword(header: string | undefined): string | null {
  if (!header) return null;
  const m = /^Basic\s+([A-Za-z0-9+/=_-]+)\s*$/i.exec(header);
  if (!m) return null;
  let decoded: string;
  try {
    decoded = Buffer.from(m[1], "base64").toString("utf8");
  } catch {
    return null;
  }
  const colon = decoded.indexOf(":");
  if (colon < 0) return null;
  const password = decoded.slice(colon + 1);
  return password || null;
}

const REALM = 'Basic realm="Digital Brain Git", charset="UTF-8"';

function plain(res: ServerResponse, status: number, text: string, headers: Record<string, string> = {}) {
  if (res.headersSent) {
    res.end();
    return;
  }
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(`${text}\n`);
}

/**
 * Ablehnung eines Push mit lesbarer Meldung: In der Ref-Anzeige versteht
 * git ein `ERR`-Paket und zeigt „remote error: …“; beim direkten POST
 * bleibt nur 403.
 */
function denyPush(res: ServerResponse, route: GitRoute, message: string) {
  if (route.phase === "advertise") {
    res.writeHead(200, { "Content-Type": "application/x-git-receive-pack-advertisement", "Cache-Control": "no-store" });
    res.end(Buffer.concat([pktLine("# service=git-receive-pack\n"), PKT_FLUSH, pktLine(`ERR ${message}`)]));
    return;
  }
  plain(res, 403, message);
}

const limiter = new FailureLimiter();

/** Größter Push in Bytes (`receive.maxInputSize`), Standard 2 GiB; leer = Standard. */
export function maxPushBytes(env: Record<string, string | undefined> = process.env): number {
  return positiveIntFromEnv(env.GIT_MAX_PUSH_BYTES, 2 * 1024 ** 3);
}

/** Zeitlimit eines Git-HTTP-Aufrufs, Standard 1 h (große Pushes über langsame Leitungen); leer = Standard. */
export function requestTimeoutMs(env: Record<string, string | undefined> = process.env): number {
  return positiveNumberFromEnv(env.GIT_HTTP_TIMEOUT_MS, 60 * 60_000);
}

export const handleGitHttp: GitHttpHandler = async (req, res) => {
  let url: URL;
  try {
    url = new URL(req.url ?? "/", "http://localhost");
  } catch {
    return plain(res, 400, "Ungültige Adresse.");
  }
  const route = parseGitRoute(url.pathname, url.searchParams, req.method);
  if (!route) return plain(res, 404, "Nicht gefunden.");

  // Anmeldung
  const ip = clientAddress(req);
  const blocked = limiter.blockedFor(ip);
  if (blocked > 0) {
    return plain(res, 429, "Zu viele fehlgeschlagene Anmeldungen. Bitte später erneut versuchen.", { "Retry-After": String(Math.ceil(blocked / 1000)) });
  }
  const secret = basicPassword(req.headers.authorization);
  if (!secret) return plain(res, 401, "Anmeldung erforderlich: Benutzername beliebig, Passwort = API-Key oder Zugriffstoken des Repos.", { "WWW-Authenticate": REALM });
  // `dbr_…` = Repo-Zugriffstoken (Regel 9), alles andere wie bisher API-Key.
  // Ein Token geht nie an actorFromApiKey und umgekehrt.
  const viaToken = looksLikeRepoToken(secret);
  const actor: Actor | null = viaToken ? await actorFromRepoToken(secret) : await actorFromApiKey(secret);
  if (!actor) {
    limiter.fail(ip);
    return plain(res, 401, viaToken ? "Zugriffstoken ungültig, abgelaufen oder widerrufen." : "API-Key ungültig, abgelaufen oder widerrufen.", { "WWW-Authenticate": REALM });
  }
  limiter.succeed(ip);

  // Repo und Rechte (unsichtbar = nicht vorhanden; ein Token eines anderen
  // Repos sieht hier nichts — dieselbe 404 wie bei einem unsichtbaren Repo).
  const project = await prisma.project.findUnique({ where: { slug: route.projectSlug }, select: { id: true } });
  const repo = project ? await prisma.repo.findUnique({ where: { projectId_slug: { projectId: project.id, slug: route.repoSlug } } }) : null;
  if (!repo) return plain(res, 404, "Repository nicht gefunden.");
  const gitRef = { id: repo.id, projectId: repo.projectId, topicId: repo.topicId, kind: repo.kind };
  try {
    await requireGitRepoRole(actor, gitRef, "VIEWER");
  } catch (err) {
    if (err instanceof NotFoundError || err instanceof AccessDeniedError) return plain(res, 404, "Repository nicht gefunden.");
    throw err;
  }
  const push = route.service === "receive-pack";
  if (push) {
    if (repo.kind === "MIRROR") {
      return denyPush(res, route, "Dieses Repo ist ein Spiegel und schreibgeschützt. Bitte in die Quelle pushen.");
    }
    try {
      await requireGitRepoRole(actor, gitRef, "EDITOR");
    } catch (err) {
      // Archiviertes Projekt (lib/access Regel 7): klare Meldung im git-Client.
      if (err instanceof ArchivedProjectError) return denyPush(res, route, err.message);
      if (err instanceof AccessDeniedError || err instanceof NotFoundError) {
        return denyPush(
          res,
          route,
          viaToken
            ? "Kein Schreibrecht: Push braucht ein Zugriffstoken mit Recht „Schreiben“ und mindestens die Rolle Bearbeiten."
            : "Kein Schreibrecht: Push braucht einen API-Key mit WRITE-Zugriff und mindestens die Rolle Bearbeiten.",
        );
      }
      throw err;
    }
  }

  const gitDir = repoGitDir(repo.id);
  if (!(await repoExists(gitDir))) return plain(res, 404, "Repository nicht gefunden.");

  // Nacharbeiten nach einem Push laufen VOR dem Ende der Antwort: wenn der
  // git-Client fertig meldet, stimmen Repo-Daten und Index-Job schon.
  const onSuccess =
    push && route.phase === "rpc"
      ? () => afterPush(repo, actor).catch((err) => console.error("[git] Nacharbeiten nach Push fehlgeschlagen:", err))
      : undefined;
  await runBackend(req, res, route, repo, actor, ip, onSuccess);
};

/** Führt git http-backend aus; true, wenn es mit Exit 0 endete. */
function runBackend(
  req: IncomingMessage,
  res: ServerResponse,
  route: GitRoute,
  repo: Repo,
  actor: Actor,
  ip: string,
  onSuccess?: () => Promise<void>,
): Promise<boolean> {
  const push = route.service === "receive-pack";
  const env: Record<string, string> = {
    GIT_PROJECT_ROOT: reposRoot(),
    GIT_HTTP_EXPORT_ALL: "1",
    PATH_INFO: `/${repo.id}.git/${route.phase === "advertise" ? "info/refs" : `git-${route.service}`}`,
    REQUEST_METHOD: req.method ?? "GET",
    QUERY_STRING: route.phase === "advertise" ? `service=git-${route.service}` : "",
    CONTENT_TYPE: String(req.headers["content-type"] ?? ""),
    REMOTE_USER: actor.userId,
    REMOTE_ADDR: ip,
  };
  const length = req.headers["content-length"];
  if (length && /^\d+$/.test(length)) env.CONTENT_LENGTH = length;
  const encoding = String(req.headers["content-encoding"] ?? "").toLowerCase();
  if (encoding === "gzip" || encoding === "x-gzip") env.HTTP_CONTENT_ENCODING = encoding;
  const proto = req.headers["git-protocol"];
  if (typeof proto === "string" && /^[A-Za-z0-9=:._-]{1,100}$/.test(proto)) env.HTTP_GIT_PROTOCOL = proto;

  const config: GitConfig = [
    ["http.getanyfile", "false"],
    ["http.uploadpack", "true"],
    ["http.receivepack", push ? "true" : "false"],
    ["receive.maxInputSize", String(maxPushBytes())],
    ["uploadpack.allowFilter", "true"],
  ];
  const child = spawnGit(["http-backend"], { env, config });

  return new Promise<boolean>((resolve) => {
    let head: Buffer = Buffer.alloc(0);
    let headDone = false;
    let finished = false;
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), requestTimeoutMs());

    const done = (ok: boolean) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve(ok);
    };

    // Abbruch durch den Client → Prozess beenden.
    const abort = () => {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    };
    req.on("aborted", abort);
    res.on("close", () => {
      if (!res.writableFinished) abort();
    });

    req.pipe(child.stdin!);
    child.stdin!.on("error", () => undefined);
    child.stderr!.on("data", (d: Buffer) => {
      if (stderr.length < 4000) stderr += d.toString("utf8");
    });

    child.stdout!.on("data", (d: Buffer) => {
      if (headDone) {
        if (!res.write(d)) {
          child.stdout!.pause();
          res.once("drain", () => child.stdout!.resume());
        }
        return;
      }
      head = head.length ? Buffer.concat([head, d]) : d;
      let parsed;
      try {
        parsed = parseCgiHead(head);
      } catch (err) {
        console.error("[git] Ungültige Antwort von http-backend:", err);
        abort();
        plain(res, 502, "Interner Fehler.");
        return;
      }
      if (!parsed) return;
      headDone = true;
      const headers: Record<string, string | string[]> = { "Cache-Control": "no-cache, max-age=0, must-revalidate" };
      for (const [name, value] of parsed.headers) {
        const lower = name.toLowerCase();
        if (lower === "connection" || lower === "transfer-encoding") continue;
        const prev = headers[name];
        headers[name] = prev === undefined ? value : Array.isArray(prev) ? [...prev, value] : [prev, value];
      }
      res.writeHead(parsed.status, parsed.statusText || undefined, headers);
      const rest = head.subarray(parsed.bodyOffset);
      if (rest.length) res.write(rest);
      head = Buffer.alloc(0);
    });

    child.on("error", (err) => {
      console.error("[git] http-backend nicht startbar:", err);
      plain(res, 500, "Git ist auf dem Server nicht verfügbar.");
      done(false);
    });
    child.on("close", (code) => {
      if (!headDone) {
        if (code !== 0) console.error(`[git] http-backend endete mit ${code}: ${stderr.trim().slice(0, 500)}`);
        plain(res, 500, "Interner Fehler.");
        return done(false);
      }
      if (code !== 0 && stderr) console.error(`[git] http-backend (${route.service}) endete mit ${code}: ${stderr.trim().slice(0, 500)}`);
      const finish = () => {
        res.end();
        done(code === 0);
      };
      if (code === 0 && onSuccess) void onSuccess().finally(finish);
      else finish();
    });
  });
}

/** Nach einem angenommenen Push: Zeitpunkt, Standard-Branch/HEAD, Index, Ereignis, Audit. */
async function afterPush(repo: Repo, actor: Actor): Promise<void> {
  const gitDir = repoGitDir(repo.id);
  const branches = (await listRefs(gitDir)).filter((r) => r.kind === "branch").map((r) => r.name);
  let defaultBranch = repo.defaultBranch;
  if (branches.length > 0 && !branches.includes(defaultBranch)) {
    // Der gesetzte Standard-Branch existiert nicht (z. B. erster Push von "master").
    defaultBranch = branches.find((b) => b === "main") ?? branches.find((b) => b === "master") ?? branches[0];
  }
  if (branches.includes(defaultBranch) && (await headBranch(gitDir)) !== defaultBranch) await setHeadBranch(gitDir, defaultBranch);
  // Ort aus der aktualisierten Zeile: das Repo kann inzwischen verschoben worden sein.
  const updated = await prisma.repo.update({ where: { id: repo.id }, data: { lastPushedAt: new Date(), defaultBranch } });
  await requestIndex("REPO", repo.id);
  await publish("git.pushed", { repoId: repo.id, projectId: updated.projectId, topicId: updated.topicId });
  // Push-Ziel (lib/git/push-mirror.ts): nach der Ruhezeit übertragen; ein Fehler beim Einplanen stört den Push nicht.
  await requestPushMirror(repo.id).catch((err) => console.error("[git] Push-Ziel nicht eingeplant:", err instanceof Error ? err.message : err));
  await audit({
    actor,
    action: "repo.push",
    entityType: "Repo",
    entityId: repo.id,
    projectId: repo.projectId,
    topicId: repo.topicId,
    details: defaultBranch !== repo.defaultBranch ? { defaultBranch } : undefined,
  });
}
