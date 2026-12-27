/**
 * Links (Modell Bookmark) gegen die Testdatenbank: Dienste mit Rechten
 * (VIEWER, Topic-Rolle NONE, API-Key READ/WRITE), Adressprüfung, doppelte
 * Adresse, Konflikt, Verschieben samt Index-Ort, Suche mit Rechtefilter,
 * Übersicht, Schnellnotiz-Ziel, Ereignisse und Audit.
 */
import { describe, expect, it } from "vitest";

import type { Actor } from "@/lib/access/types";
import { actorFromApiKey, createApiKey } from "@/lib/auth/api-keys";
import {
  createBookmark,
  deleteBookmark,
  DuplicateBookmarkError,
  getBookmark,
  pageBookmarks,
  moveBookmark,
  updateBookmark,
} from "@/lib/bookmarks/service";
import { AccessDeniedError, ConflictError, NotFoundError } from "@/lib/errors";
import { createQuickBookmark, listRecentChanges, targetValue } from "@/lib/overview/service";
import { prisma } from "@/lib/prisma";
import { setTopicMember } from "@/lib/projects/service";
import { runIndexJob } from "@/lib/rag/indexing";
import { searchHits as search } from "./search-hits";

import { hasTestDb, makeProject, makeUser } from "./helpers";

/** Deterministisches „Embedding“ (Wortbeutel) wie in content-rag.db.test.ts. */
function fakeVector(text: string): number[] {
  const v = new Array<number>(384).fill(0);
  for (const w of text.toLowerCase().replace(/^(query|passage): /, "").match(/[\p{L}\p{N}]+/gu) ?? []) {
    let h = 7;
    for (const c of w) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    v[h % 384] += 1;
  }
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}
const fakeEmbed = async (texts: string[]) => texts.map(fakeVector);
const deps = { embedQuery: async (q: string) => fakeVector(q) };

const index = (id: string) => runIndexJob("BOOKMARK", id, { embed: fakeEmbed });

describe.skipIf(!hasTestDb)("Links mit Datenbank", () => {
  it("anlegen: normalisiert, Titel aus der Adresse, Audit, Ereignis-Job, gefährliche Adressen abgelehnt", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id);
    const b = await createBookmark(actor, { projectId: project.id, url: "HTTPS://WWW.Example.org/Docs/Start/#teil-2" });
    expect(b.url).toBe("https://www.example.org/Docs/Start/#teil-2");
    expect(b.title).toBe("example.org · Docs · Start");
    expect(b.titleAuto).toBe(true);
    expect(b.version).toBe(1);
    expect(b.fetchState).toBe("NEVER");
    expect(b.contentText).toBeNull();
    const log = await prisma.auditLog.findFirst({ where: { action: "bookmark.create", entityId: b.id } });
    expect(log).toMatchObject({ entityType: "Bookmark", channel: "WEB", projectId: project.id });
    expect((await prisma.indexStatus.findFirst({ where: { sourceType: "BOOKMARK", sourceId: b.id } }))?.state).toBe("PENDING");
    expect(await prisma.job.count({ where: { dedupeKey: `index:BOOKMARK:${b.id}`, status: "PENDING" } })).toBe(1);

    for (const bad of ["javascript:alert(1)", "data:text/html,x", "https://a:b@example.org/", "file:///etc/passwd", "ftp://example.org/"]) {
      await expect(createBookmark(actor, { projectId: project.id, url: bad }), bad).rejects.toThrow();
    }
    expect(await prisma.bookmark.count({ where: { projectId: project.id } })).toBe(1);
  });

  it("doppelte Adresse am selben Ort wird erkannt, an anderem Ort nicht; mit allowDuplicate trotzdem", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id, ["t"]);
    const first = await createBookmark(actor, { projectId: project.id, url: "https://example.org/x", title: "Erster" });
    const err = await createBookmark(actor, { projectId: project.id, url: "https://EXAMPLE.org/x" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DuplicateBookmarkError);
    expect((err as DuplicateBookmarkError).existing).toEqual({ id: first.id, title: "Erster" });
    expect(err).toBeInstanceOf(ConflictError);
    // Anderer Ort (Topic): kein Doppel
    await createBookmark(actor, { projectId: project.id, topicId: project.topics[0].id, url: "https://example.org/x" });
    // Ausdrücklich gewünscht: angelegt
    await createBookmark(actor, { projectId: project.id, url: "https://example.org/x", allowDuplicate: true });
    expect(await prisma.bookmark.count({ where: { projectId: project.id, topicId: null } })).toBe(2);
  });

  it("Rechte: VIEWER liest, ändert nicht; Topic-Rolle NONE und Fremde sehen nichts", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id, ["offen", "zu"]);
    const [offen, zu] = project.topics;
    const inZu = await createBookmark(actor, { projectId: project.id, topicId: zu.id, url: "https://example.org/geheim", title: "Geheim" });
    const atProject = await createBookmark(actor, { projectId: project.id, url: "https://example.org/offen", title: "Offen" });

    const { actor: viewer } = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.userId, role: "VIEWER" } });
    await setTopicMember(actor, zu.id, viewer.userId, "NONE");
    const seen = await getBookmark(viewer, atProject.id);
    expect(seen.canEdit).toBe(false);
    await expect(updateBookmark(viewer, atProject.id, { title: "x" })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(deleteBookmark(viewer, atProject.id)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(createBookmark(viewer, { projectId: project.id, url: "https://example.org/neu" })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(getBookmark(viewer, inZu.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(pageBookmarks(viewer, { projectId: project.id, topicId: zu.id })).rejects.toBeInstanceOf(NotFoundError);
    expect((await pageBookmarks(viewer, { projectId: project.id, topicId: offen.id })).items.length).toBe(0);

    const { actor: stranger } = await makeUser();
    await expect(getBookmark(stranger, atProject.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(pageBookmarks(stranger, { projectId: project.id })).rejects.toBeInstanceOf(NotFoundError);
    // Fehlend und unsichtbar melden dasselbe
    await expect(getBookmark(stranger, "gibt-es-nicht")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("API-Key: READ liest nur, WRITE legt an (Audit API_KEY), nur im Scope", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id, ["a", "b"]);
    const [a, b] = project.topics;
    const inB = await createBookmark(actor, { projectId: project.id, topicId: b.id, url: "https://example.org/b" });

    const read = (await actorFromApiKey((await createApiKey(actor, { name: "r", expiresAt: null, scopes: [{ topicId: a.id, access: "READ" }] })).secret))!;
    const write = (await actorFromApiKey((await createApiKey(actor, { name: "w", expiresAt: null, scopes: [{ topicId: a.id, access: "WRITE" }] })).secret))!;
    await expect(createBookmark(read, { projectId: project.id, topicId: a.id, url: "https://example.org/r" })).rejects.toBeInstanceOf(AccessDeniedError);
    const created = await createBookmark(write, { projectId: project.id, topicId: a.id, url: "https://example.org/w" });
    const log = await prisma.auditLog.findFirst({ where: { action: "bookmark.create", entityId: created.id } });
    expect(log?.channel).toBe("API_KEY");
    expect((await getBookmark(read, created.id)).canEdit).toBe(false);
    await expect(getBookmark(write, inB.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(createBookmark(write, { projectId: project.id, url: "https://example.org/p" })).rejects.toBeInstanceOf(NotFoundError);
  });

  it("ändern: baseVersion, keine Änderung ohne neue Version, leerer Titel automatisch, Filter", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id);
    const b = await createBookmark(actor, { projectId: project.id, url: "https://example.org/alt", title: "Alt", description: "Erste Fassung" });
    const r1 = await updateBookmark(actor, b.id, { title: "Neu", description: "Zweite\r\nZeile", baseVersion: 1 });
    expect(r1).toMatchObject({ changed: true, bookmark: { version: 2, title: "Neu", description: "Zweite\nZeile" } });
    expect((await updateBookmark(actor, b.id, { title: "Neu" })).changed).toBe(false);
    await expect(updateBookmark(actor, b.id, { title: "veraltet", baseVersion: 1 })).rejects.toBeInstanceOf(ConflictError);
    await expect(updateBookmark(actor, b.id, { url: "javascript:alert(1)" })).rejects.toThrow();
    const r2 = await updateBookmark(actor, b.id, { url: "https://example.org/neu/seite", title: "" });
    expect(r2.bookmark).toMatchObject({ version: 3, url: "https://example.org/neu/seite", title: "Zweite", titleAuto: true }); // leer = automatisch: Anfang der Beschreibung
    const upd = await prisma.auditLog.findFirst({ where: { action: "bookmark.update", entityId: b.id }, orderBy: { createdAt: "desc" } });
    expect(upd?.details).toMatchObject({ fromUrl: "https://example.org/alt", toUrl: "https://example.org/neu/seite" });

    await createBookmark(actor, { projectId: project.id, url: "https://example.net/anderes", title: "Rezept Kuchen" });
    const place = { projectId: project.id };
    expect((await pageBookmarks(actor, place)).items.length).toBe(2);
    expect((await pageBookmarks(actor, place, { query: "kuchen" })).items.map((x) => x.title)).toEqual(["Rezept Kuchen"]);
    expect((await pageBookmarks(actor, place, { query: "zweite" })).items.map((x) => x.id)).toEqual([b.id]);
    expect((await pageBookmarks(actor, place, { query: "example.net" })).items.length).toBe(1);
  });

  it("verschieben zieht den Index-Ort mit, löschen räumt Index und Status ab; Ereignisse an beide Orte", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id, ["ziel"]);
    const topic = project.topics[0];
    const b = await createBookmark(actor, { projectId: project.id, url: "https://example.org/wandert", title: "Wanderlink" });
    await index(b.id);
    expect(await prisma.chunk.count({ where: { sourceType: "BOOKMARK", sourceId: b.id, topicId: null } })).toBeGreaterThan(0);
    await moveBookmark(actor, b.id, { topicId: topic.id });
    expect(await prisma.chunk.count({ where: { sourceType: "BOOKMARK", sourceId: b.id, topicId: topic.id } })).toBeGreaterThan(0);
    expect(await prisma.chunk.count({ where: { sourceType: "BOOKMARK", sourceId: b.id, topicId: null } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: "bookmark.move", entityId: b.id } })).toBe(1);

    const other = await makeProject(owner.id, ["fremd"]);
    await expect(moveBookmark(actor, b.id, { topicId: other.topics[0].id })).rejects.toThrow(/gehört nicht zu diesem Projekt/);

    await deleteBookmark(actor, b.id);
    expect(await prisma.bookmark.count({ where: { id: b.id } })).toBe(0);
    expect(await prisma.chunk.count({ where: { sourceType: "BOOKMARK", sourceId: b.id } })).toBe(0);
    expect(await prisma.indexStatus.count({ where: { sourceType: "BOOKMARK", sourceId: b.id } })).toBe(0);
  });

  it("Suche findet Links nach Titel und Beschreibung, verlinkt in die App, filtert nach Recht und Quellart", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id, ["offen", "zu"]);
    const [offen, zu] = project.topics;
    const word = `zauberwort${Date.now().toString(36)}`;
    const byTitle = await createBookmark(actor, { projectId: project.id, topicId: offen.id, url: "https://example.org/a", title: `Anleitung ${word}` });
    const byDesc = await createBookmark(actor, { projectId: project.id, topicId: zu.id, url: "https://example.org/b", title: "Ohne", description: `Hier steht das ${word}.` });
    await index(byTitle.id);
    await index(byDesc.id);

    const ids = async (a: Actor, extra: Partial<Parameters<typeof search>[1]> = {}) =>
      (await search(a, { query: word, limit: 20, ...extra }, deps)).map((h) => h.sourceId).sort();
    expect(await ids(actor)).toEqual([byTitle.id, byDesc.id].sort());
    const hit = (await search(actor, { query: word, topicId: offen.id }, deps))[0];
    expect(hit).toMatchObject({ sourceType: "BOOKMARK", sourceId: byTitle.id, title: `Anleitung ${word}` });
    expect(hit.href).toBe(`/projekte/${project.slug}/topics/offen/links/${byTitle.id}`);
    expect(await ids(actor, { sourceTypes: ["NOTE"] })).toEqual([]);
    expect(await ids(actor, { sourceTypes: ["BOOKMARK"] })).toEqual([byTitle.id, byDesc.id].sort());

    const { actor: viewer } = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.userId, role: "VIEWER" } });
    await setTopicMember(actor, zu.id, viewer.userId, "NONE");
    expect(await ids(viewer)).toEqual([byTitle.id]);
    const { actor: stranger } = await makeUser();
    expect(await ids(stranger)).toEqual([]);
  });

  it("Übersicht zeigt Links nur Lesern; Schnellnotiz-Ziel legt Links an", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id, ["t"]);
    const b = await createQuickBookmark(actor, { target: targetValue(project.id, project.topics[0].id), url: "https://example.org/schnell", title: "" });
    expect(b).toMatchObject({ topicId: project.topics[0].id, title: "example.org · Schnell" });
    await expect(createQuickBookmark(actor, { target: targetValue(project.id, project.topics[0].id), url: "https://example.org/schnell" })).rejects.toBeInstanceOf(
      DuplicateBookmarkError,
    );
    const recent = await listRecentChanges(actor, { limit: 50 });
    const item = recent.find((r) => r.id === b.id);
    expect(item).toMatchObject({ kind: "BOOKMARK", action: "gespeichert", href: `/projekte/${project.slug}/topics/t/links/${b.id}` });

    const { actor: stranger } = await makeUser();
    expect((await listRecentChanges(stranger, { limit: 50 })).some((r) => r.id === b.id)).toBe(false);
  });
});
