/**
 * MCP über HTTP (Streamable HTTP, zustandslos) unter /api/mcp
 * (app/api/mcp/route.ts). Aufbau wie im Schwesterprojekt.
 *
 * Ablauf je Anfrage: Methode → Origin → Sperre nach Fehlversuchen → API-Key
 * → Anfragegrenze je Key → MCP.
 *
 * - Zustandslos: je POST ein neuer McpServer und ein neuer Transport
 *   (ohne Sitzungskennung, JSON-Antworten statt SSE). Keine Sitzungsdaten
 *   im Speicher — funktioniert hinter jedem Reverse-Proxy und über
 *   Neustarts. GET (SSE-Strom) und DELETE (Sitzung beenden) braucht es
 *   nicht; sie werden mit 405 beantwortet, wie die Spezifikation es erlaubt.
 * - Anmeldung NUR per `Authorization: Bearer <API-Key>`. Das Sitzungs-Cookie
 *   der Web-App zählt hier nicht (Maschinenkanal, damit auch kein CSRF);
 *   Keys in der URL werden nicht angenommen. MFA betrifft API-Keys nicht.
 * - 401 einheitlich und ohne Grund: Key fehlt, Format falsch, unbekannt,
 *   widerrufen, abgelaufen oder Nutzer gesperrt. 403: Key ohne Scope.
 * - Jede Anfrage prüft den Key neu — Widerruf, Ablauf, Sperre und
 *   Rechteänderungen wirken beim nächsten Aufruf.
 * - Geloggt wird nie der Key, höchstens sein öffentlicher Anfang
 *   (`dbk_<12 Hex>`).
 *
 * Bewusst ohne next/* — Tests rufen den Handler direkt auf.
 */
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";

import { transferAccessOf } from "@/lib/access/rules";
import { keyPrefixOf } from "@/lib/auth/api-key-format";
import { actorFromApiKey, bearerToken } from "@/lib/auth/api-keys";
import { clientIpFromRequest } from "@/lib/client-ip";
import { urlUploadsAllowed, type UrlFetchDeps } from "@/lib/content/url-upload";
import { effectiveConnectorUrl } from "@/lib/settings/connector";
import type { SearchDeps } from "@/lib/rag/search";

import { createToolContext, loadPlaces, publicBaseUrl } from "./context";
import { MCP_MAX_BODY_BYTES, mcpWriteBodyLimit } from "./limits";
import { createMcpServer } from "./register";

/** Fehlversuche (401) je Absender und Zeitfenster, danach 429 bis Fensterende. */
export const MCP_AUTH_FAILURE_LIMIT = 20;
export const MCP_AUTH_FAILURE_WINDOW_MS = 10 * 60 * 1000;
/** Anfragen je Key und Minute (gegen Schleifen fehlerhafter Clients). */
export const MCP_RATE_LIMIT_PER_MINUTE = 300;
const RATE_WINDOW_MS = 60 * 1000;
/** Obergrenze der gemerkten Absender bzw. Keys. */
const MAX_TRACKED = 10_000;

const REALM = "digital-brain";

const BASE_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

// ---------------------------------------------------------------------------
// Antworten
// ---------------------------------------------------------------------------

function jsonError(status: number, message: string, headers: Record<string, string> = {}): Response {
  // JSON-RPC-Fehlerform wie beim Transport des SDK; die id ist unbekannt.
  return new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }), {
    status,
    headers: { ...BASE_HEADERS, "Content-Type": "application/json", ...headers },
  });
}

/** 405 für alles außer POST — zustandslos, ohne SSE-Strom und Sitzungen. */
export function methodNotAllowed(): Response {
  return jsonError(405, "Method not allowed — this endpoint accepts POST only.", { Allow: "POST" });
}

function unauthorized(credentialSent: boolean): Response {
  // Bewusst ohne Grund: ob ein Key unbekannt, widerrufen oder abgelaufen ist, verrät die Antwort nicht.
  const challenge = credentialSent ? `Bearer realm="${REALM}", error="invalid_token"` : `Bearer realm="${REALM}"`;
  return jsonError(401, "Unauthorized: a valid Digital Brain API key is required (Authorization: Bearer dbk_…).", {
    "WWW-Authenticate": challenge,
  });
}

function withBaseHeaders(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(BASE_HEADERS)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

// ---------------------------------------------------------------------------
// Absender, Origin, Sperre, Anfragegrenze
// ---------------------------------------------------------------------------

/**
 * Absender für die Sperre nach Fehlversuchen — dieselbe Regel wie überall
 * (lib/client-ip.ts): ohne TRUST_PROXY die TCP-Verbindung (von server.ts
 * eingetragen), mit TRUST_PROXY=N der N-te Eintrag von rechts in
 * X-Forwarded-For. Hinter Reverse-Proxy und Gateway (claude.ai-Connector)
 * muss TRUST_PROXY passen, sonst teilen sich alle Clients einen Zähler und
 * ein fehlerhafter sperrte alle aus (docs/betrieb/claude-connector.md).
 */
export function clientAddress(req: Request, env: NodeJS.ProcessEnv = process.env): string {
  return clientIpFromRequest(req, env);
}

/**
 * Erlaubte Origins (Schutz gegen DNS-Rebinding aus dem Browser, wie die
 * MCP-Spezifikation verlangt). MCP-Clients wie Claude Code oder mcp-remote
 * sind keine Browser und schicken KEINEN Origin — Anfragen ohne Origin sind
 * erlaubt. Mit Origin nur die eigene Adresse (AUTH_URL), die Adresse des
 * claude.ai-Connectors (Gateway; Verwaltung bzw. MCP_CONNECTOR_URL) oder
 * Einträge aus MCP_ALLOWED_ORIGINS (kommagetrennt); sonst 403. Keine
 * CORS-Kopfzeilen — fremde Webseiten können Antworten ohnehin nicht lesen.
 */
function allowedOrigins(env: NodeJS.ProcessEnv, extra: readonly (string | null | undefined)[] = []): Set<string> {
  const list = new Set<string>();
  for (const raw of [env.AUTH_URL, ...(env.MCP_ALLOWED_ORIGINS ?? "").split(","), ...extra]) {
    const value = raw?.trim();
    if (!value) continue;
    try {
      list.add(new URL(value).origin);
    } catch {
      // ungültige Einträge ignorieren
    }
  }
  return list;
}

export function originAllowed(req: Request, env: NodeJS.ProcessEnv = process.env, extra: readonly (string | null | undefined)[] = []): boolean {
  const origin = req.headers.get("origin");
  if (origin === null) return true;
  return allowedOrigins(env, extra).has(origin);
}

/** Wie originAllowed, lädt die Connector-Adresse aber nur, wenn ein fremder Origin kommt. */
async function originAllowedWithConnector(req: Request, env: NodeJS.ProcessEnv): Promise<boolean> {
  if (originAllowed(req, env)) return true;
  try {
    return originAllowed(req, env, [await effectiveConnectorUrl(env)]);
  } catch {
    return false;
  }
}

type WindowEntry = { count: number; resetAt: number };

/**
 * Zähler je Schlüssel und festem Zeitfenster, im Speicher des Prozesses
 * (gilt je Prozess, ein Neustart leert ihn). Gegen das Erraten von Keys
 * braucht es das nicht (256 Bit Zufall) — es begrenzt Last und Log-Rauschen.
 */
class WindowCounter {
  private entries = new Map<string, WindowEntry>();
  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** Sekunden bis Fensterende, wenn die Grenze erreicht ist, sonst 0. */
  blockedFor(key: string, now: number): number {
    const e = this.entries.get(key);
    if (!e) return 0;
    if (e.resetAt <= now) {
      this.entries.delete(key);
      return 0;
    }
    return e.count >= this.limit ? Math.ceil((e.resetAt - now) / 1000) : 0;
  }

  hit(key: string, now: number): void {
    const e = this.entries.get(key);
    if (e && e.resetAt > now) {
      e.count += 1;
      return;
    }
    if (this.entries.size >= MAX_TRACKED) this.prune(now);
    this.entries.set(key, { count: 1, resetAt: now + this.windowMs });
  }

  private prune(now: number): void {
    for (const [k, v] of this.entries) if (v.resetAt <= now) this.entries.delete(k);
    while (this.entries.size >= MAX_TRACKED) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  clear(): void {
    this.entries.clear();
  }
}

const failures = new WindowCounter(MCP_AUTH_FAILURE_LIMIT, MCP_AUTH_FAILURE_WINDOW_MS);
const requests = new WindowCounter(MCP_RATE_LIMIT_PER_MINUTE, RATE_WINDOW_MS);

/** Nur für Tests: Sperren und Zähler zurücksetzen. */
export function resetMcpLimits(): void {
  failures.clear();
  requests.clear();
}

/** Für Logs: öffentlicher Anfang des Keys, nie das Geheimnis. */
function keyLabel(token: string | null): string {
  if (!token) return "kein Key";
  return keyPrefixOf(token) ?? "ungültiges Format";
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

export type McpHandlerOptions = {
  /** Nur für Tests: Embedding der Suchanfrage ersetzen. */
  searchDeps?: SearchDeps;
  /** Nur für Tests: Abruf von Adressen (`url` bei upload_file/replace_file). */
  urlFetch?: UrlFetchDeps;
  env?: NodeJS.ProcessEnv;
};

export async function handleMcpPost(req: Request, opts: McpHandlerOptions = {}): Promise<Response> {
  const env = opts.env ?? process.env;
  if (!(await originAllowedWithConnector(req, env))) {
    console.warn(`[mcp] 403 fremder Origin ${JSON.stringify(req.headers.get("origin"))}`);
    return jsonError(403, "Forbidden: origin not allowed.");
  }

  const client = clientAddress(req, env);
  const now = Date.now();
  const retryAfter = failures.blockedFor(client, now);
  if (retryAfter > 0) {
    return jsonError(429, "Too many failed authentication attempts — try again later.", { "Retry-After": String(retryAfter) });
  }

  const header = req.headers.get("authorization");
  const token = bearerToken(header);
  if (!token) {
    failures.hit(client, now);
    return unauthorized(header !== null);
  }

  let actor;
  try {
    actor = await actorFromApiKey(token);
  } catch (err) {
    console.error(`[mcp] Prüfung des Keys fehlgeschlagen (${keyLabel(token)}):`, (err as Error).message);
    return jsonError(503, "Service unavailable.");
  }
  const label = keyLabel(token);
  if (!actor || actor.kind !== "apiKey") {
    failures.hit(client, now);
    console.warn(`[mcp] 401 (${label}, Absender ${client})`);
    return unauthorized(true);
  }
  // Ein Key ohne Scope taugt nur mit eigenem Transfer-Recht (lib/access).
  if (actor.scopes.length === 0 && transferAccessOf(actor) === "NONE") {
    console.warn(`[mcp] 403 Key ohne Scope (${label})`);
    return jsonError(403, "Forbidden: this API key has no project or topic scope.", {
      "WWW-Authenticate": `Bearer realm="${REALM}", error="insufficient_scope"`,
    });
  }

  const rateKey = actor.apiKeyId;
  const rateRetry = requests.blockedFor(rateKey, now);
  if (rateRetry > 0) {
    console.warn(`[mcp] 429 Anfragegrenze (${label})`);
    return jsonError(429, "Too many requests — try again later.", { "Retry-After": String(rateRetry) });
  }
  requests.hit(rateKey, now);

  let places;
  let urlUploads = false;
  try {
    places = await loadPlaces(actor);
    urlUploads = places.anyWritable() && (await urlUploadsAllowed(actor));
  } catch (err) {
    console.error(`[mcp] Rechte laden fehlgeschlagen (${label}):`, err);
    return jsonError(503, "Service unavailable.");
  }
  const allowWrite = places.anyWritable();
  const ctx = createToolContext({ actor, label, allowWrite, baseUrl: publicBaseUrl(env), places, urlUploads, searchDeps: opts.searchDeps, urlFetch: opts.urlFetch });
  const server = createMcpServer(ctx);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    // Größeres Limit (Uploads als Base64) erst nach der Prüfung des Keys.
    maxRequestBodySize: allowWrite ? mcpWriteBodyLimit(env) : MCP_MAX_BODY_BYTES,
  });
  try {
    await server.connect(transport);
    return withBaseHeaders(await transport.handleRequest(req));
  } catch (err) {
    console.error(`[mcp] Fehler (${label}):`, err);
    return jsonError(500, "Internal error.");
  } finally {
    // JSON-Modus: die Antwort ist vollständig, der Server wird nicht mehr gebraucht.
    await server.close().catch(() => {});
  }
}
