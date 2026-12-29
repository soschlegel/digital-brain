/**
 * Abruf der Zielseiten gegen die Testdatenbank und einen lokalen HTTP-Server:
 * Schalter (nur Admin über Web, Audit, Bestand einreihen), Einreihen beim
 * Anlegen/Ändern, „Neu abrufen“ mit Rechten, Lauf mit Ergebnis (Titel und
 * Beschreibung nur füllen, wenn automatisch bzw. leer; `updatedAt` bleibt),
 * blockierte, nicht unterstützte und vorübergehend fehlgeschlagene Abrufe,
 * Ausschalten während des Wartens, Adressänderung während des Abrufs und
 * Suche über den Seitentext (Treffer als „Seiteninhalt“ gekennzeichnet).
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { actorFromApiKey, createApiKey } from "@/lib/auth/api-keys";
import { BACKFILL_SPACING_MS, fetchDedupeKey, refetchBookmark, runBookmarkFetchBackfill, setBookmarkFetch } from "@/lib/bookmarks/fetch";
import { PageFetchError } from "@/lib/bookmarks/fetch-http";
import { runBookmarkFetch } from "@/lib/bookmarks/fetch-run";
import { BOOKMARK_FETCH_ENABLED_KEY, isBookmarkFetchEnabled } from "@/lib/bookmarks/fetch-settings";
import { setEntryArchived } from "@/lib/content/archive";
import { createBookmark, getBookmark, updateBookmark } from "@/lib/bookmarks/service";
import { AccessDeniedError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { runIndexJob } from "@/lib/rag/indexing";
import { searchHits as search } from "./search-hits";

import { hasTestDb, makeProject, makeUser } from "./helpers";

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

type Handler = (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;
let server: Server;
let origin = "";
const routes = new Map<string, Handler>();

const run = (id: string, attempts = 1, maxAttempts = 3) => runBookmarkFetch(id, { attempts, maxAttempts }, { fetch: { allowOrigins: [origin] }, hostGapMs: 0 });

async function enable(on: boolean) {
  if (on) await prisma.instanceSetting.upsert({ where: { key: BOOKMARK_FETCH_ENABLED_KEY }, create: { key: BOOKMARK_FETCH_ENABLED_KEY, value: true }, update: { value: true } });
  else await prisma.instanceSetting.deleteMany({ where: { key: BOOKMARK_FETCH_ENABLED_KEY } });
}

describe.skipIf(!hasTestDb)("Abruf der Zielseiten mit Datenbank", () => {
  beforeAll(async () => {
    server = createServer((req, res) => {
      const h = routes.get((req.url ?? "/").split("?")[0]);
      if (!h) {
        res.statusCode = 404;
        res.end();
        return;
      }
      void Promise.resolve(h(req, res)).catch(() => res.destroy());
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
    await enable(false);
  });
  afterEach(() => enable(false));

  it("Schalter: Standard aus, nur Admins über die Web-Sitzung, Audit, Einschalten reiht den Bestand gedrosselt ein", async () => {
    expect(await isBookmarkFetchEnabled()).toBe(false);
    const { actor: user } = await makeUser();
    await expect(setBookmarkFetch(user, true)).rejects.toBeInstanceOf(AccessDeniedError);
    const { user: admin, actor } = await makeUser("ADMIN");
    const project = await makeProject(admin.id);
    const key = await createApiKey(actor, { name: "k", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }] });
    const keyActor = await actorFromApiKey(key.secret);
    await expect(setBookmarkFetch(keyActor!, true)).rejects.toBeInstanceOf(AccessDeniedError);
    expect(await isBookmarkFetchEnabled()).toBe(false);

    // Bestand: zwei nie abgerufene, einer schon abgerufen
    const a = await createBookmark(actor, { projectId: project.id, url: "https://example.org/eins" });
    const b = await createBookmark(actor, { projectId: project.id, url: "https://example.org/zwei" });
    const c = await createBookmark(actor, { projectId: project.id, url: "https://example.org/drei" });
    await prisma.bookmark.update({ where: { id: c.id }, data: { fetchState: "FETCHED", contentText: "alt" } });
    expect(await prisma.job.count({ where: { type: "bookmark.fetch", dedupeKey: { in: [a.id, b.id].map(fetchDedupeKey) } } })).toBe(0);

    await prisma.job.deleteMany({ where: { type: "bookmark.fetch.backfill" } });
    await setBookmarkFetch(actor, true);
    expect(await isBookmarkFetchEnabled()).toBe(true);
    expect((await prisma.auditLog.findFirst({ where: { action: "settings.bookmark_fetch" }, orderBy: { createdAt: "desc" } }))?.details).toEqual({ enabled: true });
    expect(await prisma.job.count({ where: { type: "bookmark.fetch.backfill", status: "PENDING" } })).toBe(1);

    const t0 = new Date();
    await runBookmarkFetchBackfill(t0);
    const jobs = await prisma.job.findMany({ where: { type: "bookmark.fetch", dedupeKey: { in: [a.id, b.id, c.id].map(fetchDedupeKey) } }, orderBy: { runAt: "asc" } });
    expect(jobs).toHaveLength(2);
    expect(jobs.every((j) => j.maxAttempts === 3)).toBe(true);
    // Gedrosselt: Abstände von BACKFILL_SPACING_MS
    const gaps = new Set(jobs.map((j) => (j.runAt.getTime() - t0.getTime()) % BACKFILL_SPACING_MS));
    expect(gaps).toEqual(new Set([0]));
    expect((await prisma.bookmark.findUniqueOrThrow({ where: { id: a.id } })).fetchState).toBe("PENDING");
    expect((await prisma.bookmark.findUniqueOrThrow({ where: { id: c.id } })).fetchState).toBe("FETCHED");
    await prisma.job.deleteMany({ where: { type: { in: ["bookmark.fetch", "bookmark.fetch.backfill"] } } });
  });

  it("Anlegen und neue Adresse reihen nur bei eingeschaltetem Abruf ein; „Neu abrufen“ braucht EDITOR", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id);
    const off = await createBookmark(actor, { projectId: project.id, url: "https://example.org/aus" });
    expect(off.fetchState).toBe("NEVER");
    expect(await prisma.job.count({ where: { dedupeKey: fetchDedupeKey(off.id) } })).toBe(0);
    await expect(refetchBookmark(actor, off.id)).rejects.toBeInstanceOf(ValidationError);

    await enable(true);
    const on = await createBookmark(actor, { projectId: project.id, url: "https://example.org/an" });
    expect((await prisma.bookmark.findUniqueOrThrow({ where: { id: on.id } })).fetchState).toBe("PENDING");
    expect(await prisma.job.count({ where: { type: "bookmark.fetch", dedupeKey: fetchDedupeKey(on.id), status: "PENDING" } })).toBe(1);

    // Neue Adresse verwirft den alten Abruf und reiht neu ein; nur Titel ändern nicht.
    await prisma.bookmark.update({ where: { id: off.id }, data: { fetchState: "FETCHED", contentText: "alter Text", contentDescription: "alt" } });
    await updateBookmark(actor, off.id, { title: "Nur Titel" });
    expect((await prisma.bookmark.findUniqueOrThrow({ where: { id: off.id } })).contentText).toBe("alter Text");
    await updateBookmark(actor, off.id, { url: "https://example.org/neu" });
    const moved = await prisma.bookmark.findUniqueOrThrow({ where: { id: off.id } });
    expect(moved).toMatchObject({ fetchState: "PENDING", contentText: null, contentDescription: null });
    expect(await prisma.job.count({ where: { dedupeKey: fetchDedupeKey(off.id), status: "PENDING" } })).toBe(1);

    // Rechte: Leser darf nicht, Fremde sehen nichts, EDITOR darf (mit Audit).
    const { user: viewer, actor: viewerActor } = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.id, role: "VIEWER" } });
    await expect(refetchBookmark(viewerActor, on.id)).rejects.toBeInstanceOf(AccessDeniedError);
    const { actor: stranger } = await makeUser();
    await expect(refetchBookmark(stranger, on.id)).rejects.toThrow(/nicht gefunden|not found/i);
    await refetchBookmark(actor, on.id);
    expect(await prisma.auditLog.count({ where: { action: "bookmark.fetch_request", entityId: on.id } })).toBe(1);
    // Ein Job je Link
    expect(await prisma.job.count({ where: { dedupeKey: fetchDedupeKey(on.id) } })).toBe(1);
    await prisma.job.deleteMany({ where: { dedupeKey: { in: [fetchDedupeKey(on.id), fetchDedupeKey(off.id)] } } });
  });

  it("abgerufen: Text, Titel und Beschreibung nur bei automatischem Titel/leerer Beschreibung; updatedAt bleibt; Suche findet Seitentext", async () => {
    routes.set("/artikel", (_q, s) => {
      s.setHeader("Content-Type", "text/html; charset=utf-8");
      s.end(
        `<html><head><title>Der echte Titel</title><meta name="description" content="Worum es geht"></head>` +
          `<body><nav>Menü</nav><article><h1>Überschrift</h1><p>Hier steht das Wort Quastenflosser nur auf der Seite.</p></article></body></html>`,
      );
    });
    await enable(true);
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id);
    const auto = await createBookmark(actor, { projectId: project.id, url: `${origin}/artikel` });
    const own = await createBookmark(actor, { projectId: project.id, url: `${origin}/artikel`, title: "Mein Titel", description: "Meine Notiz", allowDuplicate: true });
    const before = await prisma.bookmark.findUniqueOrThrow({ where: { id: auto.id } });

    expect(await run(auto.id)).toBe("fetched");
    expect(await run(own.id)).toBe("fetched");
    const a = await getBookmark(actor, auto.id);
    expect(a).toMatchObject({
      fetchState: "FETCHED",
      fetchError: null,
      contentType: "text/html",
      contentTitle: "Der echte Titel",
      contentDescription: "Worum es geht",
      finalUrl: `${origin}/artikel`,
      title: "Der echte Titel",
      description: "Worum es geht",
      version: 2,
    });
    expect(a.contentText).toContain("Quastenflosser");
    expect(a.contentText).not.toContain("Menü");
    expect(a.fetchedAt).not.toBeNull();
    expect(a.updatedAt.getTime()).toBe(before.updatedAt.getTime());
    const o = await getBookmark(actor, own.id);
    expect(o).toMatchObject({ title: "Mein Titel", description: "Meine Notiz", version: 1, contentTitle: "Der echte Titel" });

    const log = await prisma.auditLog.findFirst({ where: { action: "bookmark.fetch", entityId: auto.id } });
    expect(log).toMatchObject({ channel: "SYSTEM", userId: null });
    expect(log?.details).toMatchObject({ state: "FETCHED", host: new URL(origin).host, titleFilled: true, descriptionFilled: true });
    expect(await prisma.job.count({ where: { dedupeKey: `index:BOOKMARK:${auto.id}`, status: "PENDING" } })).toBe(1);

    await runIndexJob("BOOKMARK", auto.id, { embed: fakeEmbed });
    const hits = await search(actor, { query: "Quastenflosser", projectId: project.id }, { embedQuery: async (q) => fakeVector(q) });
    const hit = hits.find((h) => h.sourceId === auto.id);
    expect(hit?.position.heading).toEqual(["Seiteninhalt"]);
    expect(hit?.href).toContain(`/links/${auto.id}`);
    // Fremde ohne Recht finden nichts
    const { actor: stranger } = await makeUser();
    expect(await search(stranger, { query: "Quastenflosser" }, { embedQuery: async (q) => fakeVector(q) })).toHaveLength(0);
  });

  it("sehr lange Seite: gekürzt gespeichert, mit Hinweis und Grenze (Issue #176)", async () => {
    let words = 30_000;
    routes.set("/lang", (_q, s) => {
      s.setHeader("Content-Type", "text/plain; charset=utf-8");
      s.end("wort ".repeat(words));
    });
    await enable(true);
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id);
    const b = await createBookmark(actor, { projectId: project.id, url: `${origin}/lang` });
    expect(await run(b.id)).toBe("fetched");
    const long = await getBookmark(actor, b.id);
    expect(long.contentText!.length).toBeLessThanOrEqual(100_000);
    expect(long.fetchError).toBe("Sehr lange Seite: Nur die ersten 100.000 Zeichen sind gespeichert und durchsuchbar.");
    words = 100;
    expect(await run(b.id)).toBe("fetched");
    expect((await getBookmark(actor, b.id)).fetchError).toBeNull();
  });

  it("übersprungener neuer Abruf behält den Kürzungshinweis des gespeicherten Texts (Issue #180)", async () => {
    let status = 200;
    let words = 30_000;
    routes.set("/lang2", (_q, s) => {
      s.statusCode = status;
      s.setHeader("Content-Type", "text/plain; charset=utf-8");
      s.end("wort ".repeat(words));
    });
    await enable(true);
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id);
    const b = await createBookmark(actor, { projectId: project.id, url: `${origin}/lang2` });
    expect(await run(b.id)).toBe("fetched");
    const note = "Sehr lange Seite: Nur die ersten 100.000 Zeichen sind gespeichert und durchsuchbar.";
    const state = () => prisma.bookmark.findUniqueOrThrow({ where: { id: b.id }, select: { fetchState: true, fetchError: true } });

    // Archiviert, während der Abruf wartet — auch nach einem gescheiterten Versuch und zweimaligem Klick.
    await refetchBookmark(actor, b.id);
    await refetchBookmark(actor, b.id);
    expect(await state()).toEqual({ fetchState: "PENDING", fetchError: null });
    status = 503;
    await expect(run(b.id, 1, 3)).rejects.toBeInstanceOf(PageFetchError);
    await setEntryArchived(actor, "link", b.id, true);
    expect(await run(b.id, 2, 3)).toBe("skipped");
    expect(await state()).toEqual({ fetchState: "FETCHED", fetchError: note });

    // Wieder aktiv und inzwischen kurz: Der Hinweis verschwindet, auch bei einem weiteren übersprungenen Abruf.
    await setEntryArchived(actor, "link", b.id, false);
    status = 200;
    words = 100;
    await refetchBookmark(actor, b.id);
    expect(await run(b.id)).toBe("fetched");
    await refetchBookmark(actor, b.id);
    await enable(false);
    expect(await run(b.id)).toBe("skipped");
    expect(await state()).toEqual({ fetchState: "FETCHED", fetchError: null });
    await prisma.job.deleteMany({ where: { dedupeKey: fetchDedupeKey(b.id) } });
  });

  it("blockiert (intern), nicht unterstützt (Typ) und alter Seitentext wird verworfen", async () => {
    await enable(true);
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id);
    const internal = await createBookmark(actor, { projectId: project.id, url: "http://10.0.0.1/admin" });
    expect(await run(internal.id)).toBe("blocked");
    expect(await prisma.bookmark.findUniqueOrThrow({ where: { id: internal.id } })).toMatchObject({ fetchState: "BLOCKED", fetchError: "Interne Adressen werden nicht abgerufen." });
    const meta = await createBookmark(actor, { projectId: project.id, url: "http://169.254.169.254/latest/meta-data/" });
    expect(await run(meta.id)).toBe("blocked");

    routes.set("/bild", (_q, s) => {
      s.setHeader("Content-Type", "image/png");
      s.end("PNG");
    });
    const img = await createBookmark(actor, { projectId: project.id, url: `${origin}/bild` });
    await prisma.bookmark.update({ where: { id: img.id }, data: { fetchState: "FETCHED", contentText: "früher Text", contentTitle: "früher" } });
    expect(await run(img.id)).toBe("unsupported");
    const after = await prisma.bookmark.findUniqueOrThrow({ where: { id: img.id } });
    expect(after).toMatchObject({ fetchState: "UNSUPPORTED", contentText: null, contentTitle: null });
    expect(after.fetchError).toContain("image/png");
  });

  it("vorübergehender Fehler: wiederholen (PENDING mit Hinweis), nach dem letzten Versuch FAILED", async () => {
    routes.set("/kaputt", (_q, s) => {
      s.statusCode = 503;
      s.end();
    });
    await enable(true);
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id);
    const b = await createBookmark(actor, { projectId: project.id, url: `${origin}/kaputt` });
    const err = await run(b.id, 1, 3).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PageFetchError);
    const mid = await prisma.bookmark.findUniqueOrThrow({ where: { id: b.id } });
    expect(mid.fetchState).toBe("PENDING");
    expect(mid.fetchError).toContain("Neuer Versuch folgt (Versuch 1 von 3)");
    expect(await run(b.id, 3, 3)).toBe("failed");
    expect(await prisma.bookmark.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({ fetchState: "FAILED", fetchError: "Die Seite antwortete mit Status 503." });

    routes.set("/weg", (_q, s) => {
      s.statusCode = 404;
      s.end();
    });
    const gone = await createBookmark(actor, { projectId: project.id, url: `${origin}/weg` });
    // 404 ist endgültig: kein Wiederholen schon beim ersten Versuch.
    expect(await run(gone.id, 1, 3)).toBe("failed");
  });

  it("ausgeschaltet während des Wartens: nichts abrufen; Adressänderung während des Abrufs: Ergebnis verwerfen", async () => {
    let hits = 0;
    routes.set("/zaehler", (_q, s) => {
      hits++;
      s.setHeader("Content-Type", "text/plain");
      s.end("text");
    });
    await enable(true);
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id);
    const b = await createBookmark(actor, { projectId: project.id, url: `${origin}/zaehler` });
    await enable(false);
    expect(await run(b.id)).toBe("skipped");
    expect(hits).toBe(0);
    expect((await prisma.bookmark.findUniqueOrThrow({ where: { id: b.id } })).fetchState).toBe("NEVER");

    await enable(true);
    routes.set("/wechsel", async (_q, s) => {
      // Während die Seite lädt, ändert jemand die Adresse.
      await updateBookmark(actor, c.id, { url: "https://example.org/anders" });
      s.setHeader("Content-Type", "text/plain");
      s.end("gehört zur alten Adresse");
    });
    const c = await createBookmark(actor, { projectId: project.id, url: `${origin}/wechsel` });
    expect(await run(c.id)).toBe("stale");
    const now = await prisma.bookmark.findUniqueOrThrow({ where: { id: c.id } });
    expect(now).toMatchObject({ url: "https://example.org/anders", fetchState: "PENDING", contentText: null });
    await prisma.job.deleteMany({ where: { dedupeKey: { in: [fetchDedupeKey(b.id), fetchDedupeKey(c.id)] } } });
  });
});
