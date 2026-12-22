/**
 * Sprechende Link-Titel gegen die Testdatenbank: Teilen → Link statt Notiz
 * (nur Adresse bzw. Adresse mit kurzem Begleittext), Titelwahl beim Anlegen,
 * Verbesserung durch den Abruf (lokale Testseite), eigener Titel bleibt,
 * Titelvorschlag für Bestand, MCP-Weg über createBookmark ohne Titel.
 */
import { mkdtempSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runBookmarkFetch } from "@/lib/bookmarks/fetch-run";
import { BOOKMARK_FETCH_ENABLED_KEY } from "@/lib/bookmarks/fetch-settings";
import { createBookmark, getBookmark, suggestedBookmarkTitle, updateBookmark } from "@/lib/bookmarks/service";
import { titleFromUrl } from "@/lib/bookmarks/url";
import { targetValue } from "@/lib/overview/service";
import { prisma } from "@/lib/prisma";
import { shareToPlace } from "@/lib/share/service";
import { loadShare, stageShare } from "@/lib/share/staging";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const B = "----linktitelgrenze";

function shareBody(fields: Record<string, string>): ReadableStream<Uint8Array> {
  const parts = Object.entries(fields).map(([k, v]) => `--${B}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`);
  const buf = Buffer.from(`${parts.join("")}--${B}--\r\n`);
  return new ReadableStream({
    start(c) {
      c.enqueue(new Uint8Array(buf));
      c.close();
    },
  });
}

let server: Server;
let origin = "";
const pages = new Map<string, string>();
const run = (id: string) => runBookmarkFetch(id, { attempts: 1, maxAttempts: 1 }, { fetch: { allowOrigins: [origin] }, hostGapMs: 0 });

async function enableFetch(on: boolean) {
  if (on) await prisma.instanceSetting.upsert({ where: { key: BOOKMARK_FETCH_ENABLED_KEY }, create: { key: BOOKMARK_FETCH_ENABLED_KEY, value: true }, update: { value: true } });
  else await prisma.instanceSetting.deleteMany({ where: { key: BOOKMARK_FETCH_ENABLED_KEY } });
}

describe.skipIf(!hasTestDb)("Link-Titel mit Datenbank", () => {
  let prevDataDir: string | undefined;
  beforeAll(async () => {
    prevDataDir = process.env.DATA_DIR;
    process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "linktitel-"));
    server = createServer((req, res) => {
      const html = pages.get((req.url ?? "/").split("?")[0]);
      if (html === undefined) {
        res.statusCode = 404;
        res.end();
        return;
      }
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(html);
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    process.env.DATA_DIR = prevDataDir;
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
    await enableFetch(false);
  });

  it("Teilen: nur eine Adresse (App schickt ihren Namen als Titel) → Link mit sprechendem Titel statt Notiz", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id, ["sammeln"]);
    const owner = { userId: user.id, sessionId: "sitzung-linktitel" };
    const reddit = "https://www.reddit.com/r/Kochen/comments/1abc2de/sauerteig_anf%C3%A4ngerfragen/?share_id=Xy12&utm_source=share";
    const id = await stageShare(owner, shareBody({ title: "Reddit", text: reddit, url: "" }), B);
    const r = await shareToPlace(actor, owner, id!, { target: targetValue(project.id, project.topics[0].id) });
    expect(r.kind).toBe("link");
    if (r.kind !== "link") return;
    const b = await getBookmark(actor, r.bookmarkId);
    expect(b).toMatchObject({ title: "reddit.com · r/Kochen · Sauerteig anfängerfragen", titleAuto: true, description: "", topicId: project.topics[0].id });
    expect(await prisma.note.count({ where: { projectId: project.id } })).toBe(0);
    expect(await loadShare(owner, id!)).toBeNull();

    // Begleittext der App bleibt als Beschreibung erhalten und gibt den Titel
    const id2 = await stageShare(owner, shareBody({ title: "", text: "Brot backen ohne Kneten https://vm.tiktok.com/ZGeAbC123/", url: "" }), B);
    const r2 = await shareToPlace(actor, owner, id2!, { target: targetValue(project.id, null) });
    expect(r2.kind).toBe("link");
    if (r2.kind !== "link") return;
    expect(await getBookmark(actor, r2.bookmarkId)).toMatchObject({ title: "Brot backen ohne Kneten", description: "Brot backen ohne Kneten" });

    // Eigener Titel aus dem Formular gilt als eigener
    const id3 = await stageShare(owner, shareBody({ title: "Reddit", text: "https://example.org/a", url: "" }), B);
    const r3 = await shareToPlace(actor, owner, id3!, { target: targetValue(project.id, null), title: "Für Sonntag" });
    if (r3.kind !== "link") throw new Error("Link erwartet");
    expect(await getBookmark(actor, r3.bookmarkId)).toMatchObject({ title: "Für Sonntag", titleAuto: false });

    // Ausdrücklich als Notiz: bleibt Notiz
    const id4 = await stageShare(owner, shareBody({ title: "", text: "https://example.org/b", url: "" }), B);
    const r4 = await shareToPlace(actor, owner, id4!, { target: targetValue(project.id, null), as: "notiz" });
    expect(r4).toMatchObject({ kind: "place" });
    expect(await prisma.note.count({ where: { projectId: project.id } })).toBe(1);

    // Langer eigener Text mit einer Adresse: Notiz wie bisher, nichts geht verloren
    const long = `${"Mein langer Gedanke zum Thema. ".repeat(30)}https://example.org/c`;
    const id5 = await stageShare(owner, shareBody({ title: "", text: long, url: "" }), B);
    const r5 = await shareToPlace(actor, owner, id5!, { target: targetValue(project.id, null) });
    expect(r5.kind).toBe("place");
    if (r5.kind !== "place") return;
    const note = await prisma.note.findUniqueOrThrow({ where: { id: r5.noteId! } });
    expect(note.content).toContain("https://example.org/c");
  });

  it("Abruf verbessert nur automatische Titel; eigener Titel bleibt; leerer Titel = wieder automatisch", async () => {
    pages.set("/r/Kochen/comments/1abc2de/sauerteig", `<html><head><title>Reddit - Dive into anything</title><meta property="og:site_name" content="Reddit"></head><body><p>Bitte JavaScript einschalten.</p></body></html>`);
    pages.set("/artikel/brot", `<html><head><title>Brot bleibt frisch | Zeitung</title><meta property="og:title" content="Warum Brot länger frisch bleibt"></head><body><article><p>${"Text über Brot. ".repeat(20)}</p></article></body></html>`);
    await enableFetch(true);
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);

    // Generischer Seitentitel: der beim Teilen mitgegebene Titel bleibt, Seitenname davor
    const shared = await createBookmark(actor, { projectId: project.id, url: `${origin}/r/Kochen/comments/1abc2de/sauerteig`, sharedTitle: "Mein Sauerteig wird nicht sauer" });
    expect(shared).toMatchObject({ title: "Mein Sauerteig wird nicht sauer", titleAuto: true });
    expect(await run(shared.id)).toBe("fetched");
    expect(await getBookmark(actor, shared.id)).toMatchObject({ title: "Reddit: Mein Sauerteig wird nicht sauer", titleAuto: true, contentTitle: "Reddit - Dive into anything" });

    // Nur Adresse, Seite liefert einen echten Titel (og:title vor <title>)
    const auto = await createBookmark(actor, { projectId: project.id, url: `${origin}/artikel/brot` });
    expect(auto.titleAuto).toBe(true);
    expect(await run(auto.id)).toBe("fetched");
    const a = await getBookmark(actor, auto.id);
    expect(a).toMatchObject({ title: "Warum Brot länger frisch bleibt", titleAuto: true, version: 2 });

    // Eigener Titel: der Abruf lässt ihn stehen
    const own = await updateBookmark(actor, auto.id, { title: "Meins", baseVersion: 2 });
    expect(own.bookmark).toMatchObject({ title: "Meins", titleAuto: false });
    expect(await run(auto.id)).toBe("fetched");
    expect(await getBookmark(actor, auto.id)).toMatchObject({ title: "Meins", titleAuto: false, version: 3 });
    // Ein eigener, aussagekräftiger Titel bekommt keinen Vorschlag
    expect(suggestedBookmarkTitle(await getBookmark(actor, auto.id))).toBeNull();

    // Leerer Titel: automatisch aus dem Gespeicherten (Seitentitel)
    const back = await updateBookmark(actor, auto.id, { title: "" });
    expect(back.bookmark).toMatchObject({ title: "Warum Brot länger frisch bleibt", titleAuto: true });

    // Unveränderter Titel im Formular (Beschreibung geändert): Merkmal bleibt
    const same = await updateBookmark(actor, auto.id, { title: "Warum Brot länger frisch bleibt", description: "Notiz dazu" });
    expect(same.bookmark.titleAuto).toBe(true);
  });

  it("Bestand: alter Titel aus der Adresse gilt als automatisch; nichtssagender eigener Titel bekommt einen Vorschlag", async () => {
    pages.set("/beitrag/kompost-anlegen", `<html><head><meta property="og:title" content="Kompost richtig anlegen"></head><body><p>${"Kompost. ".repeat(30)}</p></body></html>`);
    await enableFetch(true);
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const url = `${origin}/beitrag/kompost-anlegen`;
    const legacy = await createBookmark(actor, { projectId: project.id, url, title: "x" });
    // So sahen Links vor dem Merkmal aus: Titel = Host + Pfad, Merkmal aus
    await prisma.bookmark.update({ where: { id: legacy.id }, data: { title: titleFromUrl(url), titleAuto: false } });
    expect(suggestedBookmarkTitle(await getBookmark(actor, legacy.id))).toBe(`127.0.0.1:${new URL(origin).port} · Beitrag · Kompost anlegen`);
    expect(await run(legacy.id)).toBe("fetched");
    expect(await getBookmark(actor, legacy.id)).toMatchObject({ title: "Kompost richtig anlegen", titleAuto: true });

    // Eigener, aber nichtssagender Titel: kein stiller Umbau, nur ein Vorschlag
    const generic = await createBookmark(actor, { projectId: project.id, url: "https://www.reddit.com/r/Kochen/s/AbCdEf1234", title: "Reddit", description: "Tipps für den Sauerteig" });
    expect(generic.titleAuto).toBe(false);
    expect(suggestedBookmarkTitle(generic)).toBe("Reddit: Tipps für den Sauerteig");
    expect((await getBookmark(actor, generic.id)).title).toBe("Reddit");
  });

  it("Anlegen ohne Titel (MCP create_link, Schnellfeld): Beschreibung vor Adresse, fremder Titel gesäubert", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const a = await createBookmark(actor, { projectId: project.id, url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", description: "Sauerteig ansetzen\nmit Roggenmehl" });
    expect(a).toMatchObject({ title: "Sauerteig ansetzen", titleAuto: true });
    const b = await createBookmark(actor, { projectId: project.id, url: "https://example.org/x", sharedTitle: "Böse\u202e\u0000 Zeichen" });
    expect(b.title).toBe("Böse Zeichen");
    // Neue Adresse bei automatischem Titel: Titel folgt der Adresse
    const c = await updateBookmark(actor, b.id, { url: "https://example.org/garten/tomaten-pflanzen", title: "Böse Zeichen" });
    expect(c.bookmark).toMatchObject({ title: "example.org · Garten · Tomaten pflanzen", titleAuto: true });
  });
});
