/**
 * Binärdateien per MCP — zwei Wege, bei denen die Bytes nicht durch das
 * Modell gehen:
 *
 * 1. `url` bei upload_file/replace_file (Regel 5c): Der Server lädt die Datei.
 *    Mit ersetztem HTTP (lokaler Server über `urlFetch.allowOrigins`):
 *    Erfolg, MIME nach Name, Audit ohne Query, zu groß, Zeitlimit, interne
 *    Adresse, Weiterleitung ins Interne, Schalter aus, Fähigkeit fehlt,
 *    Ziel vor dem Abruf geprüft.
 * 2. Upload-Ticket (`request_file_upload` + PUT /api/mcp/upload/<token>):
 *    ausstellen, einlösen, zweites Einlösen, gleichzeitig, abgelaufen, Key
 *    widerrufen, Recht verloren, Größenlimit, neue Version mit veralteter
 *    Basisversion, kein Klartext-Token in DB/AuditLog, Raten, Aufräumen.
 */
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { actorFromApiKey, createApiKey, revokeApiKey, updateApiKey } from "@/lib/auth/api-keys";
import { BOOKMARK_FETCH_ENABLED_KEY } from "@/lib/bookmarks/fetch-settings";
import { createFile, readFileContent, replaceFile } from "@/lib/content/files";
import { issueUploadTicket, purgeUploadTickets } from "@/lib/content/upload-tickets";
import { createFileFromUrl, UrlUploadNotAllowedError } from "@/lib/content/url-upload";
import { prisma } from "@/lib/prisma";
import { resetRateLimits } from "@/lib/rate-limit";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";
import { handleTicketUpload } from "@/mcp/upload";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const URL_MCP = "http://localhost:3460/api/mcp";

// ── lokaler „fremder“ Server ───────────────────────────────────────────────

type Handler = (req: IncomingMessage, res: ServerResponse) => void;
let server: Server;
let origin = "";
const routes = new Map<string, Handler>();
const hits: string[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    hits.push(req.url ?? "/");
    const h = routes.get((req.url ?? "/").split("?")[0]);
    if (h) h(req, res);
    else {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
});

/** Kleines „PDF“ mit Binärbytes — der Inhalt zählt, nicht die Gültigkeit. */
const PDF = Buffer.concat([Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1"), Buffer.from(Array.from({ length: 4000 }, (_, i) => i % 256))]);

async function connect(secret: string): Promise<Client> {
  const client = new Client({ name: "vitest", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(URL_MCP), {
    fetch: (input, init) => handleMcpPost(new Request(input, init), { urlFetch: { allowOrigins: [origin], timeoutMs: 2000 } }),
    requestInit: { headers: { Authorization: `Bearer ${secret}` } },
  });
  await client.connect(transport);
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown>) {
  try {
    const res = (await client.callTool({ name, arguments: args })) as CallToolResult;
    return { ...res, text: res.content.map((c) => (c.type === "text" ? c.text : "")).join("\n") };
  } catch (err) {
    return { isError: true, text: (err as Error).message, structuredContent: undefined, content: [] };
  }
}

async function setPageFetch(enabled: boolean): Promise<void> {
  await prisma.instanceSetting.upsert({ where: { key: BOOKMARK_FETCH_ENABLED_KEY }, create: { key: BOOKMARK_FETCH_ENABLED_KEY, value: enabled }, update: { value: enabled } });
}

async function fixture(opts: { fileFromUrl?: boolean; access?: "READ" | "WRITE" } = {}) {
  const owner = await makeUser();
  const project = await makeProject(owner.user.id, ["docs"]);
  const key = await createApiKey(owner.actor, {
    name: "binär",
    expiresAt: null,
    scopes: [{ projectId: project.id, access: opts.access ?? "WRITE" }],
    fileFromUrl: opts.fileFromUrl ?? false,
  });
  return { owner, project, key };
}

function tokenOf(uploadUrl: string): string {
  const m = /\/api\/mcp\/upload\/([A-Za-z0-9_-]{43})$/.exec(uploadUrl);
  expect(m, uploadUrl).not.toBeNull();
  return m![1];
}

function put(token: string, body: Buffer | ReadableStream<Uint8Array>, headers: Record<string, string> = {}): Promise<Response> {
  const h = new Headers(headers);
  if (Buffer.isBuffer(body) && !h.has("content-length")) h.set("content-length", String(body.length));
  const req = new Request(`http://localhost:3460/api/mcp/upload/${token}`, { method: "PUT", body, headers: h, duplex: "half" } as RequestInit);
  return handleTicketUpload(req, token);
}

describe.skipIf(!hasTestDb)("MCP: Binärdateien", () => {
  const savedEnv = { ...process.env };
  beforeEach(async () => {
    resetMcpLimits();
    resetRateLimits();
    await setPageFetch(true);
  });
  afterEach(async () => {
    process.env.MAX_UPLOAD_BYTES = savedEnv.MAX_UPLOAD_BYTES;
    process.env.MCP_URL_UPLOAD_MAX_BYTES = savedEnv.MCP_URL_UPLOAD_MAX_BYTES;
    if (savedEnv.MAX_UPLOAD_BYTES === undefined) delete process.env.MAX_UPLOAD_BYTES;
    if (savedEnv.MCP_URL_UPLOAD_MAX_BYTES === undefined) delete process.env.MCP_URL_UPLOAD_MAX_BYTES;
    await setPageFetch(false);
  });

  // ── Weg 1: url ───────────────────────────────────────────────────────────

  describe("upload_file/replace_file mit url (Regel 5c)", () => {
    beforeAll(() => {
      routes.set("/bericht", (_req, res) => {
        // Die Gegenseite behauptet HTML — gespeichert wird nach dem Namen.
        res.setHeader("Content-Type", "text/html");
        res.setHeader("Content-Length", String(PDF.length));
        res.end(PDF);
      });
      routes.set("/gross", (_req, res) => {
        res.write(Buffer.alloc(3000));
        res.end(Buffer.alloc(3000));
      });
      routes.set("/langsam", (_req, res) => {
        res.write(Buffer.alloc(10));
      });
      routes.set("/nach-intern", (_req, res) => {
        res.statusCode = 302;
        res.setHeader("Location", "https://10.0.0.1/geheim.pdf");
        res.end();
      });
    });

    it("Parameter nur mit Schalter am Key UND eingeschaltetem Abruf", async () => {
      const schemaHasUrl = async (secret: string) => {
        const c = await connect(secret);
        const tools = (await c.listTools()).tools;
        await c.close();
        const props = (t: string) => Object.keys((tools.find((x) => x.name === t)?.inputSchema.properties ?? {}) as object);
        return { upload: props("upload_file").includes("url"), replace: props("replace_file").includes("url") };
      };
      const withSwitch = await fixture({ fileFromUrl: true });
      const without = await fixture();
      expect(await schemaHasUrl(withSwitch.key.secret)).toEqual({ upload: true, replace: true });
      expect(await schemaHasUrl(without.key.secret)).toEqual({ upload: false, replace: false });
      await setPageFetch(false);
      expect(await schemaHasUrl(withSwitch.key.secret)).toEqual({ upload: false, replace: false });
      // Lese-Key mit Schalter: gar keine Schreibwerkzeuge.
      const reader = await fixture({ fileFromUrl: true, access: "READ" });
      await setPageFetch(true);
      const c = await connect(reader.key.secret);
      expect((await c.listTools()).tools.map((t) => t.name)).not.toContain("upload_file");
      await c.close();
    });

    it("lädt die Datei, MIME nach Name, Audit mit Adresse ohne Query", async () => {
      const { project, key } = await fixture({ fileFromUrl: true });
      const client = await connect(key.secret);
      const res = await call(client, "upload_file", { project: project.slug, topic: "docs", name: "bericht.pdf", url: `${origin}/bericht?sig=GEHEIM123&x=1` });
      await client.close();
      expect(res.isError, res.text).toBeFalsy();
      const data = res.structuredContent as { id: string; mimeType: string; size: number };
      expect(data.mimeType).toBe("application/pdf");
      expect(data.size).toBe(PDF.length);
      const actor = (await actorFromApiKey(key.secret))!;
      const { content } = await readFileContent(actor, data.id);
      expect(content.equals(PDF)).toBe(true);
      const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "file.create", entityId: data.id } });
      expect(log.channel).toBe("API_KEY");
      expect(log.apiKeyId).toBe(actor.kind === "apiKey" ? actor.apiKeyId : null);
      const details = log.details as Record<string, unknown>;
      expect(details.source).toBe("url");
      expect(details.sourceUrl).toBe(`${origin}/bericht`);
      expect(details.sourceQueryChars).toBe("sig=GEHEIM123&x=1".length);
      expect(JSON.stringify(log.details)).not.toContain("GEHEIM123");
      // Index wie bei jedem Upload.
      expect(await prisma.indexStatus.findUnique({ where: { sourceType_sourceId: { sourceType: "FILE", sourceId: data.id } } })).not.toBeNull();
    });

    it("neue Version per url; veraltete Basisversion → Konflikt OHNE Abruf", async () => {
      const { owner, project, key } = await fixture({ fileFromUrl: true });
      const f = await createFile(owner.actor, { projectId: project.id, name: "plan.pdf", content: Buffer.from("alt") });
      const client = await connect(key.secret);
      const ok = await call(client, "replace_file", { file_id: f.id, base_version: 1, url: `${origin}/bericht` });
      expect(ok.isError, ok.text).toBeFalsy();
      expect((ok.structuredContent as { version: number }).version).toBe(2);
      const before = hits.length;
      const stale = await call(client, "replace_file", { file_id: f.id, base_version: 1, url: `${origin}/bericht` });
      expect(stale.text).toContain("[CONFLICT]");
      expect(hits.length).toBe(before);
      await client.close();
    });

    it("Ziel ohne Schreibrecht → kein Abruf", async () => {
      const { project, key } = await fixture({ fileFromUrl: true });
      const other = await makeUser();
      const foreign = await makeProject(other.user.id);
      const client = await connect(key.secret);
      const before = hits.length;
      const res = await call(client, "upload_file", { project: foreign.slug, name: "x.pdf", url: `${origin}/bericht` });
      expect(res.text).toContain("[NOT_FOUND]");
      // Name im Ordner vergeben → Konflikt, ebenfalls ohne Abruf.
      expect((await call(client, "upload_file", { project: project.slug, name: "a.txt", text: "x" })).isError).toBeFalsy();
      expect((await call(client, "upload_file", { project: project.slug, name: "a.txt", url: `${origin}/bericht` })).text).toContain("[CONFLICT]");
      expect(hits.length).toBe(before);
      await client.close();
    });

    it("zu groß, Zeitlimit, interne Adresse, Weiterleitung ins Interne, http, mehrere Quellen", async () => {
      process.env.MCP_URL_UPLOAD_MAX_BYTES = "4000";
      const { project, key } = await fixture({ fileFromUrl: true });
      const client = await connect(key.secret);
      const up = (name: string, url: string) => call(client, "upload_file", { project: project.slug, name, url });
      const big = await up("gross.bin", `${origin}/gross`);
      expect(big.text).toContain("[VALIDATION]");
      expect(big.text).toMatch(/größer/);
      const slow = await up("langsam.bin", `${origin}/langsam`);
      expect(slow.text).toMatch(/Zeitlimit/);
      const internal = await up("i.pdf", "https://192.168.1.5/a.pdf");
      expect(internal.text).toMatch(/Interne Adressen/);
      const meta = await up("m.json", "https://169.254.169.254/latest/meta-data");
      expect(meta.text).toContain("[VALIDATION]");
      const redirect = await up("r.pdf", `${origin}/nach-intern`);
      expect(redirect.text).toMatch(/intern/i);
      expect((await up("h.pdf", "http://example.org/a.pdf")).text).toMatch(/https/);
      expect((await call(client, "upload_file", { project: project.slug, name: "z.txt", text: "x", url: `${origin}/bericht` })).text).toMatch(/Genau eins/);
      await client.close();
      // Nichts davon wurde gespeichert (außer nichts).
      expect(await prisma.fileEntry.count({ where: { projectId: project.id } })).toBe(0);
    });

    it("Schalter aus bzw. Fähigkeit fehlt: verständliche Absage", async () => {
      const withKey = await fixture({ fileFromUrl: true });
      const plain = await fixture();
      const target = (f: typeof plain) => ({ projectId: f.project.id, name: "x.pdf", url: `${origin}/bericht` });
      // Fähigkeit fehlt (Dienst)
      const err1 = await createFileFromUrl((await actorFromApiKey(plain.key.secret))!, target(plain)).catch((e: unknown) => e);
      expect(err1).toBeInstanceOf(UrlUploadNotAllowedError);
      expect((err1 as Error).message).toMatch(/Darf Dateien von Adressen laden/);
      // Instanz-Schalter aus (Dienst), obwohl der Key darf
      await setPageFetch(false);
      const err2 = await createFileFromUrl((await actorFromApiKey(withKey.key.secret))!, target(withKey)).catch((e: unknown) => e);
      expect(err2).toBeInstanceOf(UrlUploadNotAllowedError);
      expect((err2 as Error).message).toMatch(/Zielseiten/);
      // Über MCP: ohne Parameter fällt `url` weg → Hinweis statt stiller Fehler
      const client = await connect(plain.key.secret);
      const res = await call(client, "upload_file", { project: plain.project.slug, name: "x.pdf", url: `${origin}/bericht` });
      expect(res.text).toContain("[VALIDATION]");
      expect(res.text).toMatch(/nicht freigeschaltet/);
      await client.close();
      // Schalter wird zwischen Werkzeugliste und Aufruf ausgeschaltet → Absage mit Grund
      await setPageFetch(true);
      const c2 = await connect(withKey.key.secret);
      await setPageFetch(false);
      const late = await call(c2, "upload_file", { project: withKey.project.slug, name: "y.pdf", url: `${origin}/bericht` });
      await c2.close();
      // Neue Anfrage → neue Werkzeugliste ohne url → Hinweis „nicht freigeschaltet“.
      expect(late.text).toMatch(/nicht freigeschaltet|Zielseiten/);
    });

    it("get_key_info nennt die Fähigkeit", async () => {
      const { key } = await fixture({ fileFromUrl: true });
      const client = await connect(key.secret);
      const info = await call(client, "get_key_info", {});
      await client.close();
      expect(info.text).toContain("may load files from addresses: yes");
      expect((info.structuredContent as { fileFromUrl: boolean }).fileFromUrl).toBe(true);
    });
  });

  // ── Weg 2: Upload-Ticket ────────────────────────────────────────────────

  describe("request_file_upload + PUT /api/mcp/upload/<token>", () => {
    async function ticket(client: Client, args: Record<string, unknown>) {
      const res = await call(client, "request_file_upload", args);
      expect(res.isError, res.text).toBeFalsy();
      const data = res.structuredContent as { uploadUrl: string; method: string; maxBytes: number; command: string; expiresAt: string };
      return { ...data, token: tokenOf(data.uploadUrl), text: res.text };
    }

    it("ausstellen, einlösen, zweites Einlösen scheitert; kein Klartext in DB/AuditLog", async () => {
      const { project, key } = await fixture();
      const client = await connect(key.secret);
      const t = await ticket(client, { project: project.slug, topic: "docs", folder: "scans", name: "vertrag.pdf" });
      await client.close();
      expect(t.method).toBe("PUT");
      expect(t.command).toBe(`curl -T "<local-file>" "${t.uploadUrl}"`);
      expect(new Date(t.expiresAt).getTime() - Date.now()).toBeGreaterThan(9 * 60_000);

      const row = await prisma.uploadTicket.findFirstOrThrow({ where: { tokenHash: createHash("sha256").update(t.token).digest("hex") } });
      expect(JSON.stringify(row)).not.toContain(t.token);
      expect(row.usedAt).toBeNull();

      const res = await put(t.token, PDF, { "content-type": "text/html" });
      expect(res.status).toBe(201);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const body = (await res.json()) as { id: string; name: string; folder: string; size: number; version: number; mimeType: string; url: string };
      expect(body).toMatchObject({ name: "vertrag.pdf", folder: "scans", size: PDF.length, version: 1, mimeType: "application/pdf" });
      expect(body.url).toContain(`/dateien/${body.id}`);
      const actor = (await actorFromApiKey(key.secret))!;
      expect((await readFileContent(actor, body.id)).content.equals(PDF)).toBe(true);

      const logs = await prisma.auditLog.findMany({ where: { OR: [{ entityId: body.id }, { entityId: row.id }] } });
      expect(logs.map((l) => l.action).sort()).toEqual(["file.create", "file.upload_ticket"]);
      for (const l of logs) {
        expect(l.channel).toBe("API_KEY");
        expect(JSON.stringify(l)).not.toContain(t.token);
      }
      expect((logs.find((l) => l.action === "file.create")!.details as { via: string }).via).toBe("upload_ticket");
      expect(await prisma.indexStatus.findUnique({ where: { sourceType_sourceId: { sourceType: "FILE", sourceId: body.id } } })).not.toBeNull();

      const again = await put(t.token, PDF);
      expect(again.status).toBe(404);
      const unknown = await put("A".repeat(43), PDF);
      expect(unknown.status).toBe(404);
      expect(await again.json()).toEqual(await unknown.json());
    });

    it("gleichzeitig eingelöst: genau einer gewinnt", async () => {
      const { project, key } = await fixture();
      const client = await connect(key.secret);
      const t = await ticket(client, { project: project.slug, name: "parallel.bin" });
      await client.close();
      const results = await Promise.all([put(t.token, PDF), put(t.token, PDF), put(t.token, PDF)]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 404, 404]);
      expect(await prisma.fileEntry.count({ where: { projectId: project.id, name: "parallel.bin" } })).toBe(1);
    });

    it("abgelaufen → 404; Aufräumlauf entfernt abgelaufene Tickets", async () => {
      const { project, key } = await fixture();
      const actor = (await actorFromApiKey(key.secret))!;
      const old = await issueUploadTicket(actor, { kind: "new", projectId: project.id, name: "alt.bin" }, new Date(Date.now() - 11 * 60_000));
      expect((await put(old.token, PDF)).status).toBe(404);
      expect(await purgeUploadTickets()).toBeGreaterThanOrEqual(1);
      expect(await prisma.uploadTicket.findUnique({ where: { id: old.ticketId } })).toBeNull();
    });

    it("Key widerrufen → 403; Recht verloren → abgelehnt; Ticket ist danach verbraucht", async () => {
      const { owner, project, key } = await fixture();
      const actor = (await actorFromApiKey(key.secret))!;
      const a = await issueUploadTicket(actor, { kind: "new", projectId: project.id, name: "a.bin" });
      const b = await issueUploadTicket(actor, { kind: "new", projectId: project.id, name: "b.bin" });
      // Recht verloren: Scope nur noch READ.
      const keyId = actor.kind === "apiKey" ? actor.apiKeyId : "";
      await updateApiKey(owner.actor, keyId, { scopes: [{ projectId: project.id, access: "READ" }] });
      const lost = await put(a.token, PDF);
      expect(lost.status).toBe(403);
      expect((await put(a.token, PDF)).status).toBe(404);
      await revokeApiKey(owner.actor, keyId);
      const revoked = await put(b.token, PDF);
      expect(revoked.status).toBe(403);
      expect(((await revoked.json()) as { error: string }).error).toMatch(/gilt nicht mehr/);
      expect(await prisma.fileEntry.count({ where: { projectId: project.id } })).toBe(0);
    });

    it("Nutzer gesperrt → 403", async () => {
      const { owner, project, key } = await fixture();
      const actor = (await actorFromApiKey(key.secret))!;
      const t = await issueUploadTicket(actor, { kind: "new", projectId: project.id, name: "c.bin" });
      await prisma.user.update({ where: { id: owner.user.id }, data: { status: "BLOCKED" } });
      expect((await put(t.token, PDF)).status).toBe(403);
    });

    it("Größenlimit: angekündigt → 413 ohne das Ticket zu verbrauchen; gestreamt → 413, nichts gespeichert", async () => {
      const { project, key } = await fixture();
      const actor = (await actorFromApiKey(key.secret))!;
      const t = await issueUploadTicket(actor, { kind: "new", projectId: project.id, name: "gross.bin" });
      process.env.MAX_UPLOAD_BYTES = "1000";
      expect((await put(t.token, Buffer.alloc(2000))).status).toBe(413);
      // Ohne Längenangabe: Abbruch beim Lesen.
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new Uint8Array(800));
          c.enqueue(new Uint8Array(800));
          c.close();
        },
      });
      const streamed = await put(t.token, stream);
      expect(streamed.status).toBe(413);
      expect(await prisma.fileEntry.count({ where: { projectId: project.id } })).toBe(0);
    });

    it("neue Version: Basisversion veraltet → beim Ausstellen und beim Einlösen Konflikt", async () => {
      const { owner, project, key } = await fixture();
      const f = await createFile(owner.actor, { projectId: project.id, name: "folien.pptx", content: Buffer.from("v1") });
      const client = await connect(key.secret);
      expect((await call(client, "request_file_upload", { file_id: f.id, base_version: 2 })).text).toContain("[CONFLICT]");
      const t = await ticket(client, { file_id: f.id, base_version: 1 });
      expect(t.text).toContain("folien.pptx");
      // Erfolgreich: Version 2.
      const ok = await put(t.token, PDF);
      expect(ok.status).toBe(200);
      expect(((await ok.json()) as { version: number }).version).toBe(2);
      // Zweites Ticket auf v2, dann ändert jemand anderes → 409.
      const t2 = await ticket(client, { file_id: f.id, base_version: 2, name: "folien-neu.pptx" });
      await client.close();
      await replaceFile(owner.actor, f.id, { content: Buffer.from("v3 von Hand") });
      const conflict = await put(t2.token, PDF);
      expect(conflict.status).toBe(409);
      const file = await prisma.fileEntry.findUniqueOrThrow({ where: { id: f.id } });
      expect(file.version).toBe(3);
      expect(file.name).toBe("folien.pptx");
    });

    it("Eingaben: Name vergeben, fehlende Angaben, fremdes Projekt, Lese-Key ohne Werkzeug", async () => {
      const { owner, project, key } = await fixture();
      await createFile(owner.actor, { projectId: project.id, name: "da.pdf", content: Buffer.from("x") });
      const client = await connect(key.secret);
      expect((await call(client, "request_file_upload", { project: project.slug, name: "da.pdf" })).text).toContain("[CONFLICT]");
      expect((await call(client, "request_file_upload", { project: project.slug })).text).toContain("[VALIDATION]");
      expect((await call(client, "request_file_upload", { file_id: "x" })).text).toContain("[VALIDATION]");
      const other = await makeUser();
      const foreign = await makeProject(other.user.id);
      expect((await call(client, "request_file_upload", { project: foreign.id, name: "x.pdf" })).text).toContain("[NOT_FOUND]");
      await client.close();
      const reader = await fixture({ access: "READ" });
      const rc = await connect(reader.key.secret);
      expect((await rc.listTools()).tools.map((t) => t.name)).not.toContain("request_file_upload");
      await rc.close();
    });

    it("fremder Origin → 403; andere Methoden → 405; Raten führt zur Sperre auch für gültige Tokens", async () => {
      const { project, key } = await fixture();
      const actor = (await actorFromApiKey(key.secret))!;
      const t = await issueUploadTicket(actor, { kind: "new", projectId: project.id, name: "o.bin" });
      expect((await put(t.token, PDF, { origin: "https://evil.example" })).status).toBe(403);
      const { uploadMethodNotAllowed } = await import("@/mcp/upload");
      expect(uploadMethodNotAllowed().status).toBe(405);
      for (let i = 0; i < 20; i++) expect((await put(`x${i}`, PDF)).status).toBe(404);
      // Gesperrt: auch das gültige Token bekommt dieselbe Absage — und bleibt unverbraucht.
      expect((await put(t.token, PDF)).status).toBe(404);
      resetRateLimits();
      expect((await put(t.token, PDF)).status).toBe(201);
    });
  });
});
