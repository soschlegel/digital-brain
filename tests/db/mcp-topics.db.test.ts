/**
 * MCP `create_topic` über den echten Handler: enge Ausnahme von Regel 5.
 * Werkzeug nur mit Schalter am Key und Projekt-WRITE; Nutzer muss das
 * Projekt verwalten dürfen; private Projekte öffnen sich nicht; das neue
 * Topic ist mit demselben Key sofort beschreibbar; Audit (API_KEY); Rate-Limit.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { beforeEach, describe, expect, it } from "vitest";

import { createApiKey, updateApiKey } from "@/lib/auth/api-keys";
import { prisma } from "@/lib/prisma";
import { resetRateLimits } from "@/lib/rate-limit";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const URL_MCP = "http://localhost:3460/api/mcp";

async function connect(secret: string): Promise<Client> {
  const client = new Client({ name: "vitest", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(URL_MCP), {
    fetch: (input, init) => handleMcpPost(new Request(input, init)),
    requestInit: { headers: { Authorization: `Bearer ${secret}` } },
  });
  await client.connect(transport);
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown>) {
  const res = (await client.callTool({ name, arguments: args })) as CallToolResult;
  return { ...res, text: res.content.map((c) => (c.type === "text" ? c.text : "")).join("\n") };
}

async function toolNames(client: Client): Promise<string[]> {
  return (await client.listTools()).tools.map((t) => t.name);
}

describe.skipIf(!hasTestDb)("MCP: Topics anlegen", () => {
  beforeEach(() => {
    resetMcpLimits();
    resetRateLimits();
  });

  it("nur mit Schalter und Projekt-WRITE; neues Topic sofort beschreibbar; Audit", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id, ["vorhanden"]);
    const [existing] = project.topics;

    // Ohne Schalter: Werkzeug fehlt, Aufruf scheitert.
    const plain = await createApiKey(actor, { name: "ohne", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }] });
    const c1 = await connect(plain.secret);
    expect(await toolNames(c1)).not.toContain("create_topic");
    const denied = await c1.callTool({ name: "create_topic", arguments: { project: project.slug, name: "X" } }).catch((e: Error) => e);
    if (denied instanceof Error) expect(denied.message).toMatch(/not found|create_topic/i);
    else expect((denied as CallToolResult).isError).toBe(true);
    await c1.close();

    // Schalter, aber nur Topic-Scope: Werkzeug fehlt.
    const topicOnly = await createApiKey(actor, { name: "topic", expiresAt: null, scopes: [{ topicId: existing.id, access: "WRITE" }], topicCreate: true });
    const c2 = await connect(topicOnly.secret);
    expect(await toolNames(c2)).not.toContain("create_topic");
    await c2.close();

    // Schalter + Projekt-READ, daneben WRITE an einem anderen Projekt: Werkzeug da, hier abgelehnt.
    const other = await makeProject(user.id);
    const mixed = await createApiKey(actor, {
      name: "gemischt",
      expiresAt: null,
      scopes: [{ projectId: project.id, access: "READ" }, { projectId: other.id, access: "WRITE" }],
      topicCreate: true,
    });
    const c3 = await connect(mixed.secret);
    expect(await toolNames(c3)).toContain("create_topic");
    const readOnly = await call(c3, "create_topic", { project: project.slug, name: "Nein" });
    expect(readOnly.isError).toBe(true);
    expect(readOnly.text).toContain("[FORBIDDEN]");
    await c3.close();

    // Schalter + Projekt-WRITE: klappt; danach Notiz im neuen Topic mit demselben Key.
    const ok = await createApiKey(actor, { name: "ja", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }], topicCreate: true });
    const c4 = await connect(ok.secret);
    const created = await call(c4, "create_topic", { project: project.slug, name: "Doku und Coding", description: "Je Thema ein Topic" });
    expect(created.isError).toBeFalsy();
    const sc = created.structuredContent as { id: string; slug: string; projectSlug: string; url: string };
    expect(sc.slug).toBe("doku-und-coding");
    expect(sc.url).toMatch(new RegExp(`/projekte/${project.slug}/topics/doku-und-coding$`));
    const note = await call(c4, "create_note", { project: project.slug, topic: sc.slug, title: "Erste Notiz", content: "Text" });
    expect(note.isError).toBeFalsy();
    expect((note.structuredContent as { topicId: string }).topicId).toBe(sc.id);
    const audit = await prisma.auditLog.findFirst({ where: { action: "topic.create", entityId: sc.id } });
    expect(audit?.channel).toBe("API_KEY");
    expect(audit?.apiKeyId).toBe(ok.id);
    // Kurzname doppelt → Konflikt, nichts angelegt
    expect((await call(c4, "create_topic", { project: project.slug, name: "Noch mal", slug: "doku-und-coding" })).text).toContain("[CONFLICT]");
    await c4.close();

    // Schalter am Key ausschalten: Werkzeug verschwindet ohne neuen Key.
    await updateApiKey(actor, ok.id, { topicCreate: false });
    const c5 = await connect(ok.secret);
    expect(await toolNames(c5)).not.toContain("create_topic");
    await c5.close();
  });

  it("Nutzer ohne Verwaltungsrecht und private Projekte: abgelehnt; Rate-Limit", async () => {
    const owner = await makeUser();
    const project = await makeProject(owner.user.id);

    // Editor des Projekts mit Schalter und Projekt-WRITE: darf nicht verwalten → abgelehnt.
    const editor = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: editor.user.id, role: "EDITOR" } });
    const ek = await createApiKey(editor.actor, { name: "e", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }], topicCreate: true });
    const ce = await connect(ek.secret);
    const res = await call(ce, "create_topic", { project: project.slug, name: "Nein" });
    expect(res.isError).toBe(true);
    expect(res.text).toContain("[FORBIDDEN]");
    await ce.close();

    // Admin (kein Mitglied): im offenen Projekt ja, nach „privat“ nicht mehr.
    const admin = await makeUser("ADMIN");
    const ak = await createApiKey(admin.actor, { name: "a", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }], topicCreate: true });
    const ca = await connect(ak.secret);
    expect((await call(ca, "create_topic", { project: project.slug, name: "Offen" })).isError).toBeFalsy();
    await prisma.project.update({ where: { id: project.id }, data: { isPrivate: true } });
    const priv = await call(ca, "create_topic", { project: project.slug, name: "Privat" });
    expect(priv.isError).toBe(true);
    expect(priv.text).toContain("[NOT_FOUND]");
    await ca.close();
    expect(await prisma.topic.count({ where: { projectId: project.id } })).toBe(1);

    // Rate-Limit: wenige je Minute und Key.
    const ok = await createApiKey(owner.actor, { name: "o", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }], topicCreate: true });
    const co = await connect(ok.secret);
    for (let i = 0; i < 5; i++) expect((await call(co, "create_topic", { project: project.slug, name: `T${i}` })).isError).toBeFalsy();
    expect((await call(co, "create_topic", { project: project.slug, name: "T6" })).text).toContain("[RATE_LIMITED]");
    await co.close();
  });
});
