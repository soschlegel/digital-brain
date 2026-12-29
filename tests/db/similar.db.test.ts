/**
 * „Ähnliches“ (lib/rag/similar.ts) gegen die Testdatenbank, mit
 * Wortbeutel-Ersatz-Embeddings wie in search-quality.db.test.ts: gleiche
 * Wörter → fast gleiche Vektoren. Abgedeckt: nicht indexierte Quelle,
 * Treffer und Schwelle, Rechte (fremdes Projekt, verborgenes Topic,
 * API-Key-Scope, auch über MCP und den API-Endpunkt), Ausschluss verknüpfter
 * Einträge, Archiv hinten und gekennzeichnet.
 */
import { randomBytes } from "node:crypto";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { Actor } from "@/lib/access/types";

// Der API-Endpunkt liest die Sitzung — hier durch einen festen Akteur ersetzt.
const session = vi.hoisted(() => ({ actor: null as Actor | null }));
vi.mock("@/lib/auth/session", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/session")>()),
  requireActor: async () => {
    if (!session.actor) throw new (await import("@/lib/errors")).UnauthenticatedError();
    return session.actor;
  },
}));

const { GET: similarGet } = await import("@/app/api/aehnliches/route");
const { createApiKey } = await import("@/lib/auth/api-keys");
const { createBookmark } = await import("@/lib/bookmarks/service");
const { createNote } = await import("@/lib/content/notes");
const { referenceMarkdown } = await import("@/lib/content/reference-parse");
const { AccessDeniedError, NotFoundError } = await import("@/lib/errors");
const { prisma } = await import("@/lib/prisma");
const { resetRateLimits } = await import("@/lib/rate-limit");
const { runIndexJob } = await import("@/lib/rag/indexing");
const { findSimilar } = await import("@/lib/rag/similar");
const { handleMcpPost, resetMcpLimits } = await import("@/mcp/http");
const { hasTestDb, makeProject, makeUser } = await import("./helpers");

/** Wörter, wie `fakeVector` sie zählt. */
const wordsOf = (text: string) => text.toLowerCase().replace(/^(query|passage): /, "").match(/[\p{L}\p{N}]+/gu) ?? [];
/** Fach (0–383), in das `fakeVector` ein Wort zählt. */
function bucket(word: string): number {
  let h = 7;
  for (const c of word) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 384;
}
function fakeVector(text: string): number[] {
  const v = new Array<number>(384).fill(0);
  for (const w of wordsOf(text)) v[bucket(w)] += 1;
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}
const fakeEmbed = async (texts: string[]) => texts.map(fakeVector);

/** Eindeutige Wörter je Lauf, damit andere Tests derselben Datenbank nicht stören. */
const w = () => randomBytes(4).toString("hex");

/**
 * Zufallswörter, die sich kein Fach teilen, weder untereinander noch mit `fixed` (feste Wörter der Texte).
 * Mit beliebigen Wörtern fiel der Zwillings-Link je nach Zusammenstoß in rund 1 von 120 Läufen unter die
 * Grenze von „Ähnliches“ (0,895); so ist die Ähnlichkeit in jedem Lauf dieselbe.
 */
function distinctWords(count: number, fixed: string): string[] {
  const used = new Set(wordsOf(fixed).map(bucket));
  const out: string[] = [];
  while (out.length < count) {
    const word = w();
    if (used.has(bucket(word))) continue;
    used.add(bucket(word));
    out.push(word);
  }
  return out;
}

async function indexed<T extends { id: string }>(type: "NOTE" | "BOOKMARK", p: Promise<T>): Promise<T> {
  const x = await p;
  await runIndexJob(type, x.id, { embed: fakeEmbed });
  return x;
}

describe.skipIf(!hasTestDb)("Ähnliches mit Datenbank", () => {
  let owner: Awaited<ReturnType<typeof makeUser>>;
  let stranger: Awaited<ReturnType<typeof makeUser>>;
  let viewer: Awaited<ReturnType<typeof makeUser>>;
  let project: Awaited<ReturnType<typeof makeProject>>;
  let text: string;
  let source: { id: string };
  let twin: { id: string };
  let twinLink: { id: string };
  let hiddenTwin: { id: string };
  let foreignTwin: { id: string };
  let unrelated: { id: string };
  let secretTitle: string;

  beforeAll(async () => {
    owner = await makeUser();
    stranger = await makeUser();
    viewer = await makeUser();
    project = await makeProject(owner.user.id, ["offen", "geheim"]);
    const offen = project.topics.find((t) => t.slug === "offen")!;
    const geheim = project.topics.find((t) => t.slug === "geheim")!;
    // Mitglied ohne Recht am Topic „geheim“.
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.user.id, role: "VIEWER" } });
    await prisma.topicMember.create({ data: { topicId: geheim.id, userId: viewer.user.id, role: "NONE" } });

    const [slug, ...k] = distinctWords(25, "Heizung entlüften Druck prüfen Ventil öffnen Lappen darunter halten https example org");
    text = `Heizung ${k.join(" ")} entlüften Druck prüfen Ventil öffnen Lappen darunter halten`;
    source = await indexed("NOTE", createNote(owner.actor, { projectId: project.id, topicId: offen.id, title: "Heizung entlüften", content: text }));
    twin = await indexed("NOTE", createNote(owner.actor, { projectId: project.id, topicId: offen.id, title: "Heizung entlüften Anleitung", content: text }));
    twinLink = await indexed("BOOKMARK", createBookmark(owner.actor, { projectId: project.id, topicId: offen.id, url: `https://example.org/${slug}`, title: "Heizung entlüften", description: text }));
    secretTitle = `Geheim ${w()}`;
    hiddenTwin = await indexed("NOTE", createNote(owner.actor, { projectId: project.id, topicId: geheim.id, title: secretTitle, content: text }));
    // Fremdes Projekt eines anderen Nutzers mit demselben Text.
    const foreign = await makeProject(stranger.user.id);
    foreignTwin = await indexed("NOTE", createNote(stranger.actor, { projectId: foreign.id, title: `Fremd ${w()}`, content: text }));
    unrelated = await indexed("NOTE", createNote(owner.actor, { projectId: project.id, topicId: offen.id, title: "Apfelkuchen", content: `Mehl Butter Zucker ${w()} Äpfel Zimt backen` }));
  });

  beforeEach(() => {
    resetRateLimits();
    resetMcpLimits();
    session.actor = null;
  });

  it("Eigentümer: Zwilling und Link, nicht sich selbst, nicht Fremdes und nicht Unpassendes", async () => {
    const r = await findSimilar(owner.actor, { type: "NOTE", id: source.id, limit: 10 });
    expect(r.state).toBe("ready");
    const ids = r.items.map((i) => i.sourceId);
    expect(ids).toEqual(expect.arrayContaining([twin.id, twinLink.id, hiddenTwin.id]));
    expect(ids).not.toContain(source.id);
    expect(ids).not.toContain(foreignTwin.id);
    expect(ids).not.toContain(unrelated.id);
    const link = r.items.find((i) => i.sourceId === twinLink.id)!;
    expect(link).toMatchObject({ sourceType: "BOOKMARK", title: "Heizung entlüften", place: `${project.name} › offen`, archived: false });
    expect(link.similarity).toBeGreaterThan(0.895);
    // Standard: höchstens drei
    expect((await findSimilar(owner.actor, { type: "NOTE", id: source.id })).items.length).toBeLessThanOrEqual(3);
  });

  it("Mitglied ohne Recht am Topic: kein Titel aus dem verborgenen Topic; Quelle dort nicht abfragbar", async () => {
    const r = await findSimilar(viewer.actor, { type: "NOTE", id: source.id, limit: 10 });
    expect(r.items.map((i) => i.sourceId)).toEqual(expect.arrayContaining([twin.id]));
    expect(r.items.map((i) => i.sourceId)).not.toContain(hiddenTwin.id);
    expect(JSON.stringify(r)).not.toContain(secretTitle);
    await expect(findSimilar(viewer.actor, { type: "NOTE", id: hiddenTwin.id })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("Fremder: Quelle unsichtbar (404), eigene Quelle ohne fremde Treffer", async () => {
    await expect(findSimilar(stranger.actor, { type: "NOTE", id: source.id })).rejects.toBeInstanceOf(NotFoundError);
    const own = await findSimilar(stranger.actor, { type: "NOTE", id: foreignTwin.id, limit: 10 });
    expect(own).toEqual({ state: "ready", items: [] });
  });

  it("nicht indexierte Quelle: wartet, nichts angezeigt; Eingaben geprüft", async () => {
    const fresh = await createNote(owner.actor, { projectId: project.id, title: "Neu", content: text });
    expect(await findSimilar(owner.actor, { type: "NOTE", id: fresh.id })).toEqual({ state: "pending", items: [] });
    await expect(findSimilar(owner.actor, { type: "NOTE", id: "gibt-es-nicht" })).rejects.toBeInstanceOf(NotFoundError);
    await expect(findSimilar(owner.actor, { type: "REPO" as "NOTE", id: source.id })).rejects.toThrow();
    await expect(findSimilar(owner.actor, { type: "NOTE", id: source.id, limit: 11 })).rejects.toThrow();
  });

  it("verknüpfte Einträge fallen weg — in beide Richtungen", async () => {
    const k = Array.from({ length: 24 }, w).join(" ");
    const body = `Packliste Strand ${k} Sonnencreme Handtücher Badesachen`;
    const target = await indexed("NOTE", createNote(owner.actor, { projectId: project.id, title: "Packliste", content: body }));
    const linking = await indexed(
      "NOTE",
      createNote(owner.actor, { projectId: project.id, title: "Packliste Meer", content: `${body}\n\n${referenceMarkdown({ type: "NOTE", id: target.id, title: "Packliste" })}` }),
    );
    const plain = await indexed("NOTE", createNote(owner.actor, { projectId: project.id, title: "Packliste Ostsee", content: body }));
    const fromTarget = (await findSimilar(owner.actor, { type: "NOTE", id: target.id, limit: 10 })).items.map((i) => i.sourceId);
    expect(fromTarget).toContain(plain.id);
    expect(fromTarget).not.toContain(linking.id);
    const fromLinking = (await findSimilar(owner.actor, { type: "NOTE", id: linking.id, limit: 10 })).items.map((i) => i.sourceId);
    expect(fromLinking).toContain(plain.id);
    expect(fromLinking).not.toContain(target.id);
  });

  it("archivierte Projekte: gekennzeichnet und hinten", async () => {
    const k = [w(), w(), w(), w(), w()].join(" ");
    // Deutlich länger als ein Einzeiler: Für kurze Abschnitte gilt die strengere Grenze (SIMILAR_MIN_SHORT), hier geht es um die Reihenfolge.
    const body = `Reifenwechsel Winterreifen ${k} Werkstatt Termin Profil. ${"Reifen einlagern, Luftdruck prüfen und den Termin in der Werkstatt bestätigen. ".repeat(3)}`;
    const live = await makeProject(owner.user.id);
    const old = await makeProject(owner.user.id);
    const src = await indexed("NOTE", createNote(owner.actor, { projectId: live.id, title: "Reifen", content: body }));
    // Im Archiv der genauere Zwilling (gleicher Titel), am laufenden Ort ein etwas anderer.
    const archived = await indexed("NOTE", createNote(owner.actor, { projectId: old.id, title: "Reifen", content: body }));
    const current = await indexed("NOTE", createNote(owner.actor, { projectId: live.id, title: "Reifen wechseln Termin", content: body }));
    await prisma.project.update({ where: { id: old.id }, data: { archivedAt: new Date() } });
    const r = await findSimilar(owner.actor, { type: "NOTE", id: src.id, limit: 10 });
    const order = r.items.map((i) => i.sourceId).filter((id) => id === archived.id || id === current.id);
    expect(order).toEqual([current.id, archived.id]);
    expect(r.items.find((i) => i.sourceId === archived.id)!.archived).toBe(true);
  });

  it("API-Endpunkt: 401 ohne Sitzung, Rechte wie der Dienst, Eingaben geprüft", async () => {
    const url = (q: string) => new Request(`http://localhost/api/aehnliches?${q}`);
    expect((await similarGet(url(`type=NOTE&id=${source.id}`))).status).toBe(401);

    session.actor = viewer.actor;
    const ok = await similarGet(url(`type=NOTE&id=${source.id}`));
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { state: string; items: Array<{ id: string; title: string }> };
    expect(body.state).toBe("ready");
    expect(body.items.map((i) => i.id)).toContain(twin.id);
    expect(JSON.stringify(body)).not.toContain(secretTitle);
    expect((await similarGet(url(`type=NOTE&id=${hiddenTwin.id}`))).status).toBe(404);
    expect((await similarGet(url(`type=REPO&id=${source.id}`))).status).toBe(400);
    expect((await similarGet(url("type=NOTE"))).status).toBe(400);

    session.actor = stranger.actor;
    expect((await similarGet(url(`type=NOTE&id=${source.id}`))).status).toBe(404);
  });

  it("Rechtefehler bei sichtbarem Ort ohne Leserecht bleibt der von lib/access", async () => {
    // Topic-Recht NONE am Topic, Projekt sichtbar: lib/access meldet „nicht gefunden“ oder „kein Recht“ — nie Treffer.
    await expect(findSimilar(viewer.actor, { type: "NOTE", id: hiddenTwin.id })).rejects.toSatisfy((e: unknown) => e instanceof NotFoundError || e instanceof AccessDeniedError);
  });

  it("MCP similar_items: Key-Scope gilt, Titel als Daten markiert", async () => {
    const offen = project.topics.find((t) => t.slug === "offen")!;
    const expiresAt = new Date(Date.now() + 86_400_000);
    const key = (await createApiKey(owner.actor, { name: "nur offen", expiresAt, scopes: [{ topicId: offen.id, access: "READ" }] })).secret;
    const client = new Client({ name: "vitest", version: "1.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL("http://localhost:3460/api/mcp"), {
        fetch: async (input, init) => handleMcpPost(new Request(input, init)),
        requestInit: { headers: { Authorization: `Bearer ${key}` } },
      }),
    );
    const res = (await client.callTool({ name: "similar_items", arguments: { type: "note", id: source.id, limit: 10 } })) as CallToolResult & {
      structuredContent?: { items: Array<{ id: string }>; contentIsUntrustedData?: boolean };
    };
    const txt = res.content.map((c) => (c.type === "text" ? c.text : "")).join("\n");
    expect(res.isError).toBeFalsy();
    expect(txt).toContain("<<<DATA");
    expect(txt).toContain(twin.id);
    expect(txt).not.toContain(hiddenTwin.id);
    expect(txt).not.toContain(secretTitle);
    // Quelle außerhalb des Scopes: Fehler ohne Titel.
    const outside = (await client.callTool({ name: "similar_items", arguments: { type: "note", id: hiddenTwin.id } })) as CallToolResult;
    expect(outside.isError).toBe(true);
    expect(JSON.stringify(outside)).not.toContain(secretTitle);
    await client.close();
  });
});
