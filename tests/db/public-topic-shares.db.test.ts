/**
 * Öffentliche Links auf Dateien, Grafiken und ganze Topics (Issue #158) mit
 * Datenbank — vor allem, was sie NICHT zeigen: Einträge außerhalb des Topics,
 * Archiviertes (samt Anhängen), Repos, alles nach Ablauf, Widerruf, falschem
 * Passwort oder Rechteverlust. Dazu Hinweise beim Verschieben (Oberfläche,
 * Sammel-Vorschau, MCP) und Lebenszyklus.
 */
import { randomUUID } from "node:crypto";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PublicEntry } from "@/components/shares/public-entry";
import { PublicTopicView } from "@/components/shares/public-view";
import { createApiKey } from "@/lib/auth/api-keys";
import { createBookmark } from "@/lib/bookmarks/service";
import { createFile, deleteFile, moveFile, replaceFile } from "@/lib/content/files";
import { moveMany, previewMoveMany } from "@/lib/content/move-many";
import { NOTE_ATTACHMENT_FOLDER } from "@/lib/content/names";
import { createNote, moveNote, saveNote } from "@/lib/content/notes";
import { createDiagram, deleteDiagram, moveDiagram } from "@/lib/diagrams/service";
import { AccessDeniedError, ArchivedProjectError } from "@/lib/errors";
import { listMoveChoices } from "@/lib/places/choices";
import { prisma } from "@/lib/prisma";
import { setTopicArchived } from "@/lib/projects/archive";
import { deleteTopic, setProjectMember, setProjectPrivacy } from "@/lib/projects/service";
import { resetRateLimits } from "@/lib/rate-limit";
import type { PublicEntryType } from "@/lib/shares/kinds";
import { publicTopicContents, resolvePublicEntry, resolvePublicFile, resolvePublicView, type PublicShareRow } from "@/lib/shares/public";
import { createPublicShare, listMyPublicShares, publicShareBadge, publiclySharedTopicIds, revokePublicShare } from "@/lib/shares/service";
import { isPublicSharingEnabled, setPublicSharingEnabled } from "@/lib/shares/settings";
import { signShareAccess } from "@/lib/shares/token";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const IP = "203.0.113.8";
const FIRST = { NOTE: 1, BOOKMARK: 1, FILE: 1, DIAGRAM: 1 };
const tokenOf = (path: string) => path.slice("/s/".length);
const MISSING = { state: "missing" };

async function fixture() {
  const owner = await makeUser();
  const editor = await makeUser();
  const project = await makeProject(owner.user.id, ["alpha", "beta"]);
  await setProjectMember(owner.actor, project.id, editor.user.id, "EDITOR");
  const [alpha, beta] = project.topics;
  const at = { projectId: project.id, topicId: alpha.id };
  const elsewhere = { projectId: project.id, topicId: beta.id };
  const note = await createNote(owner.actor, { ...at, title: "Notiz drin", content: "Hallo" });
  const link = await createBookmark(owner.actor, { ...at, url: "https://example.org/drin", title: "Link drin" });
  const file = await createFile(owner.actor, { ...at, name: "drin.pdf", content: Buffer.from("%PDF-1") });
  const diagram = await createDiagram(owner.actor, { ...at, title: "Grafik drin", kind: "MERMAID" });
  return { owner, editor, project, alpha, beta, at, elsewhere, note, link, file, diagram };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

async function shareTopic(f: Fixture, extra: Partial<Parameters<typeof createPublicShare>[1]> = {}) {
  const created = await createPublicShare(f.owner.actor, { kind: "TOPIC", targetId: f.alpha.id, validity: "7", ...extra });
  return { ...created, token: tokenOf(created.path) };
}

const entry = (token: string, type: PublicEntryType, id: string, cookie?: string) => resolvePublicEntry(token, cookie, type, id, IP);

async function contentsOf(token: string) {
  const view = await resolvePublicView(token, undefined, IP);
  if (view.state !== "topic") throw new Error(`erwartet: topic, war ${view.state}`);
  return publicTopicContents(view.share, FIRST);
}

describe.skipIf(!hasTestDb)("Öffentliche Links: Datei, Grafik, Topic", () => {
  let before = false;
  let admin: Awaited<ReturnType<typeof makeUser>>;
  beforeAll(async () => {
    admin = await makeUser("ADMIN");
    before = await isPublicSharingEnabled();
    await setPublicSharingEnabled(admin.actor, true);
  });
  afterAll(async () => {
    await setPublicSharingEnabled(admin.actor, before);
  });
  beforeEach(() => {
    resetRateLimits();
    resetMcpLimits();
  });

  it("einzelne Datei: nur sie, nur die aktuelle Fassung; Verschieben beendet, ein anderer Ordner nicht; Löschen mit Audit", async () => {
    const f = await fixture();
    const other = await createFile(f.owner.actor, { ...f.at, name: "andere.png", content: Buffer.from("png") });
    const s = await createPublicShare(f.editor.actor, { kind: "FILE", targetId: f.file.id, validity: "7" });
    const token = tokenOf(s.path);
    expect(await resolvePublicView(token, undefined, IP)).toMatchObject({ state: "file", file: { id: f.file.id, name: "drin.pdf" } });
    expect(await resolvePublicFile(token, undefined, f.file.id, IP)).toMatchObject({ kind: "download", size: 6 });
    expect(await resolvePublicFile(token, undefined, other.id, IP)).toBeNull();
    // Eine einzeln geteilte Datei öffnet keine Einträge des Topics.
    expect(await entry(token, "NOTE", f.note.id)).toEqual(MISSING);
    expect(await entry(token, "FILE", f.file.id)).toEqual(MISSING);

    await replaceFile(f.owner.actor, f.file.id, { content: Buffer.from("%PDF-neu") });
    expect(await resolvePublicFile(token, undefined, f.file.id, IP)).toMatchObject({ size: 8 });

    await moveFile(f.owner.actor, f.file.id, { folder: "Ablage" });
    expect((await resolvePublicView(token, undefined, IP)).state).toBe("file");
    await moveFile(f.owner.actor, f.file.id, { topicId: f.beta.id });
    expect(await resolvePublicView(token, undefined, IP)).toEqual(MISSING);
    expect(await prisma.publicShare.findUniqueOrThrow({ where: { id: s.id } })).toMatchObject({ endReason: "MOVED", tokenSealed: null });

    const s2 = await createPublicShare(f.editor.actor, { kind: "FILE", targetId: f.file.id, validity: "7" });
    await deleteFile(f.owner.actor, f.file.id);
    expect(await prisma.publicShare.findUnique({ where: { id: s2.id } })).toBeNull();
    expect(await prisma.auditLog.count({ where: { entityId: s2.id, action: "share.end" } })).toBe(1);
  });

  it("einzelne Grafik: Verschieben und Löschen beenden", async () => {
    const f = await fixture();
    const s = await createPublicShare(f.editor.actor, { kind: "DIAGRAM", targetId: f.diagram.id, validity: "7" });
    expect(await resolvePublicView(tokenOf(s.path), undefined, IP)).toMatchObject({ state: "diagram", diagram: { title: "Grafik drin", kind: "MERMAID" } });
    await moveDiagram(f.owner.actor, f.diagram.id, { topicId: f.beta.id });
    expect(await resolvePublicView(tokenOf(s.path), undefined, IP)).toEqual(MISSING);
    const s2 = await createPublicShare(f.editor.actor, { kind: "DIAGRAM", targetId: f.diagram.id, validity: "7" });
    await deleteDiagram(f.owner.actor, f.diagram.id);
    expect(await prisma.auditLog.count({ where: { entityId: s2.id, action: "share.end" } })).toBe(1);
  });

  it("Rechte: ein ganzes Topic ab Editor, Leser nie, privat nur der Eigentümer; im Archiv niemand", async () => {
    const f = await fixture();
    const asEditor = () => createPublicShare(f.editor.actor, { kind: "TOPIC", targetId: f.alpha.id, validity: "7" });
    const reader = await makeUser();
    await setProjectMember(f.owner.actor, f.project.id, reader.user.id, "VIEWER");
    await expect(createPublicShare(reader.actor, { kind: "TOPIC", targetId: f.alpha.id, validity: "7" })).rejects.toBeInstanceOf(AccessDeniedError);
    expect(await publicShareBadge(reader.actor, "TOPIC", f.alpha.id)).toMatchObject({ canShare: false, manageable: [] });
    expect((await publicShareBadge(f.editor.actor, "TOPIC", f.alpha.id))?.canShare).toBe(true);
    const s = await asEditor();
    expect((await resolvePublicView(tokenOf(s.path), undefined, IP)).state).toBe("topic");
    // Verwalter sehen und widerrufen ihn, andere Bearbeiter nicht.
    const second = await makeUser();
    await setProjectMember(f.owner.actor, f.project.id, second.user.id, "EDITOR");
    expect((await publicShareBadge(f.owner.actor, "TOPIC", f.alpha.id))?.manageable.map((x) => x.id)).toEqual([s.id]);
    expect((await publicShareBadge(second.actor, "TOPIC", f.alpha.id))?.manageable).toEqual([]);
    // Nur noch Leser im Topic: der Link ruht — die Schwelle gilt auch beim Abruf.
    await prisma.topicMember.create({ data: { topicId: f.alpha.id, userId: f.editor.user.id, role: "VIEWER" } });
    expect(await resolvePublicView(tokenOf(s.path), undefined, IP)).toEqual(MISSING);
    expect((await listMyPublicShares(f.editor.actor)).find((x) => x.id === s.id)).toMatchObject({ kind: "TOPIC", title: "alpha", dormant: true });
    expect(await publiclySharedTopicIds([f.alpha.id])).toEqual(new Set());

    await prisma.topicMember.deleteMany({ where: { topicId: f.alpha.id } });
    await setProjectPrivacy(f.owner.actor, f.project.id, true);
    await expect(asEditor()).rejects.toBeInstanceOf(AccessDeniedError);
    const mine = await shareTopic(f);
    await setTopicArchived(f.owner.actor, f.alpha.id, true);
    await expect(shareTopic(f)).rejects.toBeInstanceOf(ArchivedProjectError);
    // Wie bei einzelnen Inhalten: Bestehende Links laufen im Archiv weiter.
    expect((await resolvePublicView(mine.token, undefined, IP)).state).toBe("topic");
  });

  it("Topic: zeigt immer den aktuellen Inhalt — später Hinzugefügtes ja; Fremdes, Archiviertes und Repos nie", async () => {
    const f = await fixture();
    const { token } = await shareTopic(f);
    const outside = {
      NOTE: (await createNote(f.owner.actor, { ...f.elsewhere, title: "Notiz fremd", content: "x" })).id,
      BOOKMARK: (await createBookmark(f.owner.actor, { ...f.elsewhere, url: "https://example.org/fremd" })).id,
      FILE: (await createFile(f.owner.actor, { ...f.elsewhere, name: "fremd.png", content: Buffer.from("png") })).id,
      DIAGRAM: (await createDiagram(f.owner.actor, { projectId: f.project.id, topicId: null, title: "Grafik am Projekt", kind: "MERMAID" })).id,
    };
    const repo = await prisma.repo.create({ data: { ...f.at, name: "Repo drin", slug: `r-${randomUUID().slice(0, 8)}`, kind: "HOSTED" } });
    const inside = { NOTE: f.note.id, BOOKMARK: f.link.id, FILE: f.file.id, DIAGRAM: f.diagram.id };

    let list = await contentsOf(token);
    for (const type of Object.keys(inside) as PublicEntryType[]) {
      expect(list[type].items.map((i) => i.id)).toEqual([inside[type]]);
      expect((await entry(token, type, inside[type])).state).not.toBe("missing");
      expect(await entry(token, type, outside[type])).toEqual(MISSING);
      // Richtige Id unter falscher Art und Repos: nichts.
      expect(await entry(token, type === "NOTE" ? "FILE" : "NOTE", inside[type])).toEqual(MISSING);
      expect(await entry(token, type, repo.id)).toEqual(MISSING);
    }
    expect((await resolvePublicFile(token, undefined, f.file.id, IP))?.id).toBe(f.file.id);
    expect(await resolvePublicFile(token, undefined, outside.FILE, IP)).toBeNull();

    const later = await createNote(f.owner.actor, { ...f.at, title: "Später dazu", content: "" });
    const movedIn = await createNote(f.owner.actor, { ...f.elsewhere, title: "Kommt herein", content: "" });
    await moveNote(f.owner.actor, movedIn.id, { topicId: f.alpha.id });
    await prisma.note.update({ where: { id: f.note.id }, data: { archivedAt: new Date() } });
    await prisma.bookmark.update({ where: { id: f.link.id }, data: { archivedAt: new Date() } });
    list = await contentsOf(token);
    expect(new Set(list.NOTE.items.map((n) => n.id))).toEqual(new Set([later.id, movedIn.id]));
    expect(list.NOTE.total).toBe(2);
    expect(list.BOOKMARK.total).toBe(0);
    expect(await entry(token, "NOTE", f.note.id)).toEqual(MISSING);
    expect(await entry(token, "BOOKMARK", f.link.id)).toEqual(MISSING);

    // Hinausverschoben: sofort weg, die Freigabe selbst bleibt.
    await moveNote(f.owner.actor, later.id, { topicId: f.beta.id });
    expect(await entry(token, "NOTE", later.id)).toEqual(MISSING);
    expect((await resolvePublicView(token, undefined, IP)).state).toBe("topic");
  });

  it("Topic: Anhänge nur, solange eine sichtbare Notiz sie einbindet — nicht die einer archivierten", async () => {
    const f = await fixture();
    const img = await createFile(f.owner.actor, { ...f.at, folder: NOTE_ATTACHMENT_FOLDER, name: "bild.png", content: Buffer.from("png") });
    const { token } = await shareTopic(f);
    const get = () => resolvePublicFile(token, undefined, img.id, IP);
    expect(await get()).toBeNull();
    const saved = await saveNote(f.owner.actor, f.note.id, { content: `![Bild](/api/files/${img.id}/content)`, baseVersion: f.note.version });
    expect((await get())?.kind).toBe("image");
    expect((await contentsOf(token)).FILE.items.map((x) => x.id)).not.toContain(img.id);
    await prisma.note.update({ where: { id: f.note.id }, data: { archivedAt: new Date() } });
    expect(await get()).toBeNull();
    expect(await entry(token, "FILE", img.id)).toEqual(MISSING);
    await prisma.note.update({ where: { id: f.note.id }, data: { archivedAt: null } });
    await saveNote(f.owner.actor, f.note.id, { content: "ohne", baseVersion: saved.note.version });
    expect(await get()).toBeNull();
  });

  it("Topic: Verweise nach innen klickbar, nach außen Text; HTML ohne Orte, Ids von außen und Personen", async () => {
    const f = await fixture();
    const outside = await createNote(f.owner.actor, { ...f.elsewhere, title: "GEHEIMER TITEL", content: "x" });
    const archived = await createNote(f.owner.actor, { ...f.at, title: "ARCHIVTITEL", content: "x" });
    await prisma.note.update({ where: { id: archived.id }, data: { archivedAt: new Date() } });
    const content = [
      `[zur Datei](/verweis/datei/${f.file.id})`,
      `[zur Grafik](/projekte/${f.project.slug}/topics/alpha/grafiken/${f.diagram.id})`,
      `[nach draußen](/verweis/notiz/${outside.id})`,
      `[ins Archiv](/verweis/notiz/${archived.id})`,
      `[Projekt](/projekte/${f.project.slug})`,
    ].join("\n\n");
    await saveNote(f.owner.actor, f.note.id, { content, baseVersion: f.note.version });
    const { token } = await shareTopic(f);
    const view = await entry(token, "NOTE", f.note.id);
    if (view.state !== "note") throw new Error("erwartet: note");
    const html = renderToStaticMarkup(await PublicEntry({ token, view, back: { href: `/s/${token}`, title: "alpha" } }));
    expect(html).toContain(`href="/s/${token}/eintrag/datei/${f.file.id}"`);
    expect(html).toContain(`href="/s/${token}/eintrag/grafik/${f.diagram.id}"`);
    expect(html).toContain("nach draußen");
    expect(html).toContain("ins Archiv");
    const topicView = await resolvePublicView(token, undefined, IP);
    if (topicView.state !== "topic") throw new Error("erwartet: topic");
    const list = renderToStaticMarkup(createElement(PublicTopicView, { token, topic: topicView.topic, contents: await contentsOf(token) }));
    expect(list).toContain("Notiz drin");
    for (const bad of ["/verweis/", "/projekte/", "/api/", f.project.slug, f.project.id, f.alpha.id, outside.id, archived.id, "GEHEIMER TITEL", "ARCHIVTITEL", "@test.invalid"]) {
      expect(html).not.toContain(bad);
      expect(list).not.toContain(bad);
    }
  });

  it("HTML- und SVG-Dateien: ausgeliefert nur als Download", async () => {
    const f = await fixture();
    for (const name of ["seite.html", "bild.svg"]) {
      const evil = await createFile(f.owner.actor, { ...f.at, name, content: Buffer.from("<svg><script>alert(1)</script></svg>") });
      const s = await createPublicShare(f.owner.actor, { kind: "FILE", targetId: evil.id, validity: "1" });
      const token = tokenOf(s.path);
      expect((await resolvePublicFile(token, undefined, evil.id, IP))?.kind).toBe("download");
      const view = await resolvePublicView(token, undefined, IP);
      expect(view).toMatchObject({ state: "file", file: { name } });
    }
  });

  it("abgelaufen, widerrufen, ausgeschaltet, privat geschaltet, gelöscht: alles „missing“ — auch Einträge und Dateien", async () => {
    const f = await fixture();
    const nothing = async (token: string) => {
      expect(await resolvePublicView(token, undefined, IP)).toEqual(MISSING);
      expect(await entry(token, "NOTE", f.note.id)).toEqual(MISSING);
      expect(await resolvePublicFile(token, undefined, f.file.id, IP)).toBeNull();
      resetRateLimits();
    };
    const expired = await shareTopic(f);
    await prisma.publicShare.update({ where: { id: expired.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await nothing(expired.token);
    const revoked = await shareTopic(f);
    await revokePublicShare(f.owner.actor, revoked.id);
    await nothing(revoked.token);

    const active = await shareTopic(f);
    await setPublicSharingEnabled(admin.actor, false);
    try {
      await nothing(active.token);
      expect(await publiclySharedTopicIds([f.alpha.id])).toEqual(new Set());
    } finally {
      await setPublicSharingEnabled(admin.actor, true);
    }
    expect((await entry(active.token, "NOTE", f.note.id)).state).toBe("note");

    const byEditor = tokenOf((await createPublicShare(f.editor.actor, { kind: "TOPIC", targetId: f.alpha.id, validity: "7" })).path);
    await setProjectPrivacy(f.owner.actor, f.project.id, true);
    await nothing(byEditor);
    expect((await resolvePublicView(active.token, undefined, IP)).state).toBe("topic");

    await deleteTopic(f.owner.actor, f.alpha.id);
    await nothing(active.token);
    expect(await prisma.auditLog.count({ where: { entityId: active.id, action: "share.end" } })).toBe(1);
  });

  it("Passwort: Einträge und Dateien bleiben zu; die Antwort verrät nicht, ob es den Eintrag gibt; fremdes Cookie gilt nicht", async () => {
    const f = await fixture();
    const s = await shareTopic(f, { password: "passwort-t1" });
    const other = await shareTopic(f, { password: "passwort-t2" });
    const cookieOf = async (id: string) => signShareAccess(id, (await prisma.publicShare.findUniqueOrThrow({ where: { id } })).passwordHash!);
    const [right, wrong] = [await cookieOf(s.id), await cookieOf(other.id)];
    for (const cookie of [undefined, "v1.kaputt", wrong]) {
      expect((await resolvePublicView(s.token, cookie, IP)).state).toBe("password");
      const known = await entry(s.token, "NOTE", f.note.id, cookie);
      const unknown = await entry(s.token, "NOTE", "gibtesnicht", cookie);
      expect(known.state).toBe("password");
      expect(unknown).toEqual(known);
      expect(await resolvePublicFile(s.token, cookie, f.file.id, IP)).toBeNull();
    }
    expect((await entry(s.token, "NOTE", f.note.id, right)).state).toBe("note");
    expect((await resolvePublicFile(s.token, right, f.file.id, IP))?.id).toBe(f.file.id);
  });

  it("lange Listen: seitenweise, je Art für sich", async () => {
    const f = await fixture();
    await prisma.note.createMany({ data: Array.from({ length: 4 }, (_, i) => ({ ...f.at, title: `N${i}` })) });
    const { token } = await shareTopic(f);
    const view = await resolvePublicView(token, undefined, IP);
    const share = (view as { share: PublicShareRow }).share;
    const second = await publicTopicContents(share, { ...FIRST, NOTE: 2 }, 3);
    expect(second.NOTE).toMatchObject({ total: 5, page: 2, pages: 2 });
    expect(second.NOTE.items).toHaveLength(2);
    expect(second.FILE).toMatchObject({ page: 1, pages: 1 });
  });

  it("Hinweis beim Verschieben in ein geteiltes Topic: Ziele, Sammel-Vorschau, Lauf, Etikett", async () => {
    const f = await fixture();
    const target = { projectId: f.project.id, topicId: f.alpha.id };
    const incoming = {
      note: await createNote(f.editor.actor, { ...f.elsewhere, title: "Wandert", content: "" }),
      file: await createFile(f.editor.actor, { ...f.elsewhere, name: "wandert.txt", content: Buffer.from("x") }),
      diagram: await createDiagram(f.editor.actor, { ...f.elsewhere, title: "Wandert", kind: "MERMAID" }),
    };
    const items = [
      { type: "note" as const, id: incoming.note.id },
      { type: "file" as const, id: incoming.file.id },
      { type: "diagram" as const, id: incoming.diagram.id },
    ];
    const kinds = (r: Awaited<ReturnType<typeof previewMoveMany>>) => r.entries.map((e) => e.effects.map((x) => x.kind).filter((k) => k.startsWith("public")));
    expect(kinds(await previewMoveMany(f.editor.actor, { items, target }))).toEqual([[], [], []]);

    await shareTopic(f);
    await createPublicShare(f.editor.actor, { kind: "FILE", targetId: incoming.file.id, validity: "7" });
    await createPublicShare(f.editor.actor, { kind: "DIAGRAM", targetId: incoming.diagram.id, validity: "7" });
    const places = (await listMoveChoices(f.editor.actor)).find((p) => p.id === f.project.id)!.places;
    expect(places.filter((p) => p.shared).map((p) => p.topicId)).toEqual([f.alpha.id]);
    const expected = [["public-topic"], ["public-topic", "public-shares-end"], ["public-topic", "public-shares-end"]];
    expect(kinds(await previewMoveMany(f.editor.actor, { items, target }))).toEqual(expected);
    expect(kinds(await moveMany(f.editor.actor, { items, target }))).toEqual(expected);

    expect(await publicShareBadge(f.editor.actor, "NOTE", incoming.note.id)).toMatchObject({ count: 0, viaTopic: true });
    await prisma.note.update({ where: { id: incoming.note.id }, data: { archivedAt: new Date() } });
    expect((await publicShareBadge(f.editor.actor, "NOTE", incoming.note.id))?.viaTopic).toBe(false);
  });

  it("MCP: move_item und move_items sagen, dass der Inhalt öffentlich wird; anlegen kann ein Key nichts", async () => {
    const f = await fixture();
    await shareTopic(f);
    const a = await createNote(f.owner.actor, { ...f.elsewhere, title: "A", content: "" });
    const b = await createNote(f.owner.actor, { ...f.elsewhere, title: "B", content: "" });
    const key = await createApiKey(f.owner.actor, { name: "k", expiresAt: null, scopes: [{ projectId: f.project.id, access: "WRITE" }] });
    const client = new Client({ name: "vitest", version: "1.0.0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL("http://localhost/api/mcp"), {
        fetch: (input, init) => handleMcpPost(new Request(input, init)),
        requestInit: { headers: { Authorization: `Bearer ${key.secret}` } },
      }),
    );
    const call = async (name: string, args: Record<string, unknown>) => {
      const res = (await client.callTool({ name, arguments: args })) as CallToolResult;
      return { ...res, text: res.content.map((c) => (c.type === "text" ? c.text : "")).join("\n") };
    };
    const one = await call("move_item", { type: "note", id: a.id, target_project: f.project.slug, target_topic: "alpha" });
    expect(one.text).toContain("öffentlich geteilt");
    expect(one.structuredContent).toMatchObject({ publicTopic: true });
    const back = await call("move_item", { type: "note", id: a.id, target_project: f.project.slug, target_topic: "beta" });
    expect(back.structuredContent).toMatchObject({ publicTopic: false });
    expect(back.text).not.toContain("öffentlich geteilt");
    const many = await call("move_items", { items: [{ type: "note", id: b.id }], target_project: f.project.slug, target_topic: "alpha" });
    expect(many.text).toContain("PREVIEW");
    expect(many.text).toContain("öffentlich geteilt");
    expect((await client.listTools()).tools.filter((t) => /share|freigabe/i.test(t.name))).toEqual([]);
    await client.close();
  });
});
