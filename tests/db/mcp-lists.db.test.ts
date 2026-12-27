/**
 * MCP-Listen `list_notes`, `list_diagrams`, `list_files`, `list_links` über
 * mehrere Orte in EINER Abfrage (lib/content/list-places.ts) gegen den
 * unabhängig gelesenen Bestand als Maßstab: je Ort `requireContentRole` und
 * eine schlichte Abfrage ohne Blättern, dann im Speicher sortiert und geblättert. Mehrere Topics, gemischte
 * Rechte (Projekt-Leser mit verborgenem Topic, Key nur mit Topic-Scope),
 * Blättern an den Grenzen, Archiv.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { requireContentRole } from "@/lib/access";
import { actorFromApiKey, createApiKey } from "@/lib/auth/api-keys";
import { createBookmark } from "@/lib/bookmarks/service";
import { createFile } from "@/lib/content/files";
import { createNote } from "@/lib/content/notes";
import { createDiagram } from "@/lib/diagrams/service";
import { prisma } from "@/lib/prisma";
import { createToolContext } from "@/mcp/context";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";
import { listPlaces } from "@/mcp/tools/types";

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

type Listed = { text: string; isError: boolean; data: { total: number; hasMore?: boolean; offset?: number } & Record<string, unknown> };

async function call(client: Client, name: string, args: Record<string, unknown>): Promise<Listed> {
  const res = (await client.callTool({ name, arguments: args })) as CallToolResult;
  return {
    text: res.content.map((c) => (c.type === "text" ? c.text : "")).join("\n"),
    isError: Boolean(res.isError),
    data: res.structuredContent as Listed["data"],
  };
}

type Kind = "notes" | "diagrams" | "files" | "links";
const TOOL: Record<Kind, string> = { notes: "list_notes", diagrams: "list_diagrams", files: "list_files", links: "list_links" };

/** Maßstab: je Ort alles lesen, dann sortieren und blättern im Speicher. */
async function reference(secret: string, kind: Kind, a: { project: string; topic?: string; offset: number; limit: number; folder?: string }) {
  const actor = await actorFromApiKey(secret);
  if (!actor) throw new Error("Key ungültig");
  const ctx = createToolContext({ actor, label: "test", allowWrite: false });
  const { places } = await listPlaces(ctx, a.project, a.topic);
  const all: Array<{ id: string; updatedAt: Date; place: string }> = [];
  const folders: string[] = [];
  for (const pl of places) {
    const where = { projectId: pl.projectId, topicId: pl.topicId };
    await requireContentRole(actor, where, "VIEWER");
    if (kind === "notes") for (const n of await prisma.note.findMany({ where: { ...where, archivedAt: null } })) all.push({ ...n, place: pl.label });
    if (kind === "diagrams") for (const d of await prisma.diagram.findMany({ where })) all.push({ ...d, place: pl.label });
    if (kind === "links") for (const b of await prisma.bookmark.findMany({ where: { ...where, archivedAt: null } })) all.push({ ...b, place: pl.label });
    if (kind === "files") {
      const files = await prisma.fileEntry.findMany({ where, orderBy: [{ folder: "asc" }, { name: "asc" }] });
      for (const f of files) if (a.folder === undefined || f.folder === a.folder) all.push({ ...f, place: pl.label });
      // Ordner samt Elternordnern (hier nur „a/b“).
      if (files.some((f) => f.folder === "a/b")) folders.push(`${pl.label}: a`, `${pl.label}: a/b`);
    }
  }
  if (kind !== "files") all.sort((x, y) => y.updatedAt.getTime() - x.updatedAt.getTime());
  const items = all.slice(a.offset, a.offset + a.limit);
  return { total: all.length, hasMore: a.offset + a.limit < all.length, ids: items.map((x) => x.id), places: items.map((x) => x.place), folders };
}

describe.skipIf(!hasTestDb)("MCP-Listen über mehrere Orte", () => {
  let project: Awaited<ReturnType<typeof makeProject>>;
  let readerKey: string;
  let topicKey: string;
  let ownerKey: string;

  beforeAll(async () => {
    const owner = await makeUser();
    const reader = await makeUser();
    project = await makeProject(owner.user.id, ["alpha", "beta", "gamma"]);
    const [alpha, beta, gamma] = project.topics;
    // Leser: Projekt VIEWER, gamma ausdrücklich NONE (verborgen).
    await prisma.projectMember.create({ data: { projectId: project.id, userId: reader.user.id, role: "VIEWER" } });
    await prisma.topicMember.create({ data: { topicId: gamma.id, userId: reader.user.id, role: "NONE" } });

    const places = [null, alpha.id, beta.id, gamma.id];
    // Zeitstempel verschränkt über die Orte, ohne Gleichstand (Gleichstand ordnet jetzt die Id).
    let tick = Date.UTC(2026, 0, 1);
    const stamp = () => new Date((tick += 60_000));
    for (let i = 0; i < 4; i++) {
      for (const [p, topicId] of places.entries()) {
        const n = await createNote(owner.actor, { projectId: project.id, topicId, title: `N${i}-${p}`, content: "x" });
        const d = await createDiagram(owner.actor, { projectId: project.id, topicId, title: `D${i}-${p}`, kind: "MERMAID" });
        const b = await createBookmark(owner.actor, { projectId: project.id, topicId, url: `https://example.org/${i}/${p}`, title: `L${i}-${p}` });
        await createFile(owner.actor, { projectId: project.id, topicId, folder: i % 2 ? "a/b" : "", name: `f${i}-${p}.txt`, content: Buffer.from("x") });
        // Rückwärts für jeden zweiten Ort, damit die Reihenfolge nicht der Anlage folgt.
        const at = p % 2 ? new Date(Date.UTC(2027, 0, 1) - tick) : stamp();
        await prisma.note.update({ where: { id: n.id }, data: { updatedAt: at } });
        await prisma.diagram.update({ where: { id: d.id }, data: { updatedAt: at } });
        await prisma.bookmark.update({ where: { id: b.id }, data: { updatedAt: at } });
        stamp();
      }
    }
    const expiresAt = new Date(Date.now() + 86_400_000);
    readerKey = (await createApiKey(reader.actor, { name: "leser", expiresAt, scopes: [{ projectId: project.id, access: "READ" }] })).secret;
    topicKey = (await createApiKey(owner.actor, { name: "topic", expiresAt, scopes: [{ topicId: beta.id, access: "READ" }, { topicId: alpha.id, access: "WRITE" }] })).secret;
    ownerKey = (await createApiKey(owner.actor, { name: "alles", expiresAt, scopes: [{ projectId: project.id, access: "WRITE" }] })).secret;
  });

  beforeEach(() => resetMcpLimits());

  const pages = [
    { offset: 0, limit: 50 },
    { offset: 0, limit: 5 },
    { offset: 5, limit: 5 },
    { offset: 3, limit: 4 },
    { offset: 11, limit: 3 },
    { offset: 15, limit: 1 },
    { offset: 16, limit: 10 },
    { offset: 99, limit: 5 },
  ];

  async function compareAll(secret: string, topic?: string) {
    const client = await connect(secret);
    for (const kind of Object.keys(TOOL) as Kind[]) {
      for (const pg of pages) {
        const args = { project: project.slug, ...(topic ? { topic } : {}), ...pg };
        const want = await reference(secret, kind, args);
        const got = await call(client, TOOL[kind], args);
        expect(got.isError, `${kind} ${JSON.stringify(args)}: ${got.text}`).toBe(false);
        const rows = (got.data[kind] as Array<{ id: string; place: string }> | undefined) ?? [];
        expect({ total: got.data.total, ids: rows.map((r) => r.id), places: rows.map((r) => r.place) }, `${kind} ${JSON.stringify(args)}`).toEqual({
          total: want.total,
          ids: want.ids,
          places: want.places,
        });
        if (want.total > 0) expect(got.data.hasMore).toBe(want.hasMore);
        if (kind === "files" && want.total > 0) {
          if (want.folders.length) expect(got.text).toContain(`Folders: ${[...new Set(want.folders)].join(" · ")}`);
          else expect(got.text).not.toContain("Folders:");
        }
      }
    }
    // Ordnerfilter wie bisher.
    for (const pg of pages.slice(0, 3)) {
      const args = { project: project.slug, ...(topic ? { topic } : {}), folder: "a/b", ...pg };
      const want = await reference(secret, "files", args);
      const got = await call(client, "list_files", args);
      expect(((got.data.files as Array<{ id: string }> | undefined) ?? []).map((r) => r.id)).toEqual(want.ids);
      expect(got.data.total).toBe(want.total);
      expect(got.text).not.toContain("Folders:");
    }
    await client.close();
  }

  it("Projekt-Leser mit verborgenem Topic: gleiche Liste, Reihenfolge, Summe und Seiten wie vorher", async () => {
    await compareAll(readerKey);
    const client = await connect(readerKey);
    const notes = await call(client, "list_notes", { project: project.slug });
    expect(notes.data.total).toBe(12); // Projekt + alpha + beta, gamma verborgen
    expect(notes.text).not.toContain("gamma");
    expect((await call(client, "list_notes", { project: project.slug, topic: "gamma" })).text).toContain("[NOT_FOUND]");
    await client.close();
  });

  it("Key nur mit Topic-Scopes: nur diese Topics, nichts direkt am Projekt", async () => {
    await compareAll(topicKey);
    await compareAll(topicKey, "beta");
    const client = await connect(topicKey);
    expect((await call(client, "list_links", { project: project.slug })).data.total).toBe(8);
    expect((await call(client, "list_diagrams", { project: project.slug, topic: "gamma" })).text).toContain("[NOT_FOUND]");
    await client.close();
  });

  it("voller Zugriff, ein Topic und archiviertes Projekt: weiterhin lesbar und gleich", async () => {
    await compareAll(ownerKey);
    await compareAll(ownerKey, "alpha");
    await prisma.project.update({ where: { id: project.id }, data: { archivedAt: new Date() } });
    try {
      await compareAll(ownerKey);
    } finally {
      await prisma.project.update({ where: { id: project.id }, data: { archivedAt: null } });
    }
  });

  it("list_links mit Suchtext wie vorher je Ort gefiltert", async () => {
    const client = await connect(readerKey);
    const got = await call(client, "list_links", { project: project.slug, query: "/2/" });
    const actor = (await actorFromApiKey(readerKey))!;
    const ctx = createToolContext({ actor, label: "t", allowWrite: false });
    const { places } = await listPlaces(ctx, project.slug);
    const want: string[] = [];
    for (const pl of places) for (const b of await prisma.bookmark.findMany({ where: { projectId: pl.projectId, topicId: pl.topicId, url: { contains: "/2/" } } })) want.push(b.id);
    expect(((got.data.links as Array<{ id: string }>) ?? []).map((l) => l.id).sort()).toEqual(want.sort());
    expect(got.data.total).toBe(3);
    await client.close();
  });
});
