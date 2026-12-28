/**
 * Ruhige Startansicht und Schalter „Ähnliches anzeigen“ (Paket ruhigheute)
 * gegen die Testdatenbank: Einstellung (Standard, Werte, nur Web-Sitzung),
 * Auswahl der höchstens drei Dinge (Checklisten, zugewiesen, Reihenfolge,
 * „Wieder da“, „Mehr ansehen“), Fundstück (Rechte, Ausschlüsse, stabil am
 * selben Tag, „Anderes zeigen“), Zähler der Navigation, Schalter auf
 * Detailseite und API.
 */
import { randomBytes, randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Actor } from "@/lib/access/types";

// Der API-Endpunkt liest die Sitzung — hier durch einen festen Akteur ersetzt (wie similar.db.test.ts).
const session = vi.hoisted(() => ({ actor: null as Actor | null }));
vi.mock("@/lib/auth/session", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/session")>()),
  requireActor: async () => {
    if (!session.actor) throw new (await import("@/lib/errors")).UnauthenticatedError();
    return session.actor;
  },
}));

const { GET: similarGet } = await import("@/app/api/aehnliches/route");
const { Similar } = await import("@/components/content/similar");
const { createBookmark } = await import("@/lib/bookmarks/service");
const { createNote, setNoteChecklist } = await import("@/lib/content/notes");
const { AccessDeniedError } = await import("@/lib/errors");
const { setProjectHidden } = await import("@/lib/navigation/hidden");
const { calmToday, pickFind, CALM_MAX } = await import("@/lib/overview/calm");
const { getStartPrefs, setSimilarShown, setStartView } = await import("@/lib/preferences/service");
const { prisma } = await import("@/lib/prisma");
const { setProjectArchived } = await import("@/lib/projects/archive");
const { setProjectMember, setTopicMember } = await import("@/lib/projects/service");
const { resetRateLimits } = await import("@/lib/rate-limit");
const { runIndexJob } = await import("@/lib/rag/indexing");
const { navTaskCountsFor } = await import("@/lib/reminders/today");
const { setResurface } = await import("@/lib/resurface/service");
const { hasTestDb, makeProject, makeUser } = await import("./helpers");

/** Prüftag: Donnerstag, 10.12.2030, mittags in Berlin. Alles vorher Angelegte ist „alt“. */
const NOW = new Date("2030-12-10T11:00:00Z");

async function namedUser() {
  const u = await makeUser();
  const name = `Nora${randomUUID().slice(0, 6)}`;
  await prisma.user.update({ where: { id: u.user.id }, data: { name } });
  return { ...u, name };
}

describe.skipIf(!hasTestDb)("Ruhige Startansicht mit Datenbank", () => {
  beforeEach(() => {
    resetRateLimits();
    session.actor = null;
  });

  it("Einstellung: Standard „alles“ und Ähnliches an; nur gültige Werte; nur Web-Sitzung", async () => {
    const { actor } = await makeUser();
    expect(await getStartPrefs(actor.userId)).toEqual({ startView: "alles", similarShown: true });
    await setStartView(actor, "ruhig");
    await setSimilarShown(actor, "0");
    expect(await getStartPrefs(actor.userId)).toEqual({ startView: "ruhig", similarShown: false });
    for (const bad of ["Ruhig", "", "leise", 1, null]) await expect(setStartView(actor, bad)).rejects.toThrow();
    await expect(setSimilarShown(actor, "ja")).rejects.toThrow();
    expect((await getStartPrefs(actor.userId)).startView).toBe("ruhig");
    // Andere Spalten bleiben (Farbschema, Navigation).
    const row = await prisma.userPreference.findUniqueOrThrow({ where: { userId: actor.userId } });
    expect(row.theme).toBe("system");
    // Handarbeit in der Datenbank: Unbekanntes gilt als Standard.
    await prisma.userPreference.update({ where: { userId: actor.userId }, data: { startView: "bunt" } });
    expect((await getStartPrefs(actor.userId)).startView).toBe("alles");
    const key: Actor = { kind: "apiKey", userId: actor.userId, userRole: "USER", apiKeyId: "k", scopes: [] };
    await expect(setStartView(key, "ruhig")).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(setSimilarShown(key, true)).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("Heute: höchstens drei, meine vor nicht zugewiesenen, ohne Checklisten, Fremdzugewiesenes und Zukunft; dann „Wieder da“", async () => {
    const me = await namedUser();
    const other = await namedUser();
    const project = await makeProject(me.user.id);
    await setProjectMember(me.actor, project.id, other.user.id, "EDITOR");
    await createNote(me.actor, {
      projectId: project.id,
      title: "Haus",
      content: [
        `- [ ] Unzugewiesen alt bis @1.12.2030`,
        `- [ ] Meins alt bis @2.12.2030 @${me.name}`,
        `- [ ] Meins jetzt am @10.12.2030 15:00 @${me.name}`,
        `- [ ] Fremd jetzt am @10.12.2030 @${other.name}`,
        `- [ ] Meins Zukunft @20.12.2030 @${me.name}`,
        `- [ ] Ohne Datum @${me.name}`,
      ].join("\n"),
    });
    const pack = await createNote(me.actor, { projectId: project.id, title: "Packliste", content: `- [ ] Sonnencreme bis @3.12.2030 @${me.name}\n` });
    await setNoteChecklist(me.actor, pack.id, true);

    let r = await calmToday(me.actor, NOW);
    const texts = () => r.entries.map((e) => (e.kind === "task" ? e.task.text : `wieder:${e.item.title}`));
    expect(texts()).toEqual([expect.stringContaining("Meins alt"), expect.stringContaining("Meins jetzt"), expect.stringContaining("Unzugewiesen alt")]);
    expect(r.more).toBeNull();

    // „Wieder da“ steht hinter den Aufgaben — hier gibt es keinen Platz mehr, also „Mehr ansehen“ zu „Wieder da“.
    const later = await createNote(me.actor, { projectId: project.id, title: "Rezept Kürbissuppe", content: "Kürbis" });
    await setResurface(me.actor, { type: "NOTE", id: later.id, when: { date: "2030-12-09" } }, new Date("2030-12-08T11:00:00Z"));
    r = await calmToday(me.actor, NOW);
    expect(r.entries).toHaveLength(CALM_MAX);
    expect(r.entries.every((e) => e.kind === "task")).toBe(true);
    expect(r.more).toBe("wieder-da");

    // Eine Aufgabe erledigt sich → der Platz geht an „Wieder da“.
    await prisma.task.updateMany({ where: { text: { startsWith: "Unzugewiesen alt" }, note: { projectId: project.id } }, data: { done: true } });
    r = await calmToday(me.actor, NOW);
    expect(texts()).toEqual([expect.stringContaining("Meins alt"), expect.stringContaining("Meins jetzt"), "wieder:Rezept Kürbissuppe"]);
    expect(r.more).toBeNull();

    // Mehr als drei Aufgaben → „Mehr ansehen“ zu „Heute“, keine Wiedervorlage dazwischen.
    await createNote(me.actor, { projectId: project.id, title: "Garten", content: `- [ ] Hecke schneiden @10.12.2030 @${me.name}\n- [ ] Laub @9.12.2030 @${me.name}\n` });
    r = await calmToday(me.actor, NOW);
    expect(r.entries).toHaveLength(CALM_MAX);
    expect(r.entries.every((e) => e.kind === "task" && e.task.mine)).toBe(true);
    expect(r.more).toBe("heute");

    // Ausgeblendetes Projekt: nichts davon (wie „Heute“ der vollen Übersicht).
    await setProjectHidden(me.actor, project.id, true);
    r = await calmToday(me.actor, NOW);
    expect(r.entries.filter((e) => e.kind === "task")).toEqual([]);
  });

  it("Heute leer: keine Einträge, kein „Mehr ansehen“", async () => {
    const { actor } = await makeUser();
    expect(await calmToday(actor, NOW)).toEqual({ entries: [], more: null });
  });

  it("Fundstück: nur eigene, lesbare, ältere Notizen und Links; Ausschlüsse; stabil am Tag; „Anderes zeigen“ wechselt", async () => {
    const me = await namedUser();
    const other = await namedUser();
    const mine = await makeProject(me.user.id, ["privat"]);
    const shared = await makeProject(other.user.id, ["offen", "zu"]);
    await setProjectMember(other.actor, shared.id, me.user.id, "EDITOR");
    const u = randomUUID().slice(0, 6);

    const good = await createNote(me.actor, { projectId: mine.id, topicId: mine.topics[0].id, title: `Gute Notiz ${u}`, content: "# Kopf\n\nEin **wichtiger** Gedanke über den Garten." });
    const goodLink = await createBookmark(me.actor, { projectId: mine.id, url: `https://example.org/${u}`, title: `Guter Link ${u}`, description: "Rezept für Brot" });
    // Eigenes im fremden, gemeinsamen Projekt zählt auch …
    const inShared = await createNote(me.actor, { projectId: shared.id, topicId: shared.topics[0].id, title: `Gemeinsam ${u}`, content: "Text" });
    // … aber nicht mehr, wenn das Topic für mich gesperrt wird (Rechte).
    const lost = await createNote(me.actor, { projectId: shared.id, topicId: shared.topics[1].id, title: `Gesperrt ${u}`, content: "Geheim" });
    await setTopicMember(other.actor, shared.topics[1].id, me.user.id, "NONE");
    // Ausschlüsse:
    await createNote(other.actor, { projectId: shared.id, topicId: shared.topics[0].id, title: `Fremd ${u}`, content: "nicht von mir" });
    const fresh = await createNote(me.actor, { projectId: mine.id, title: `Ganz neu ${u}`, content: "frisch" });
    await prisma.note.update({ where: { id: fresh.id }, data: { createdAt: new Date("2030-12-05T10:00:00Z") } });
    const freshLink = await createBookmark(me.actor, { projectId: mine.id, url: `https://example.org/neu-${u}`, title: `Neuer Link ${u}`, description: "" });
    await prisma.bookmark.update({ where: { id: freshLink.id }, data: { createdAt: new Date("2030-12-01T10:00:00Z") } });
    const check = await createNote(me.actor, { projectId: mine.id, title: `Packliste ${u}`, content: "- [ ] Zelt" });
    await setNoteChecklist(me.actor, check.id, true);
    await createNote(me.actor, { projectId: mine.id, title: "Aufgaben", content: "- [ ] Milch" });
    await createNote(me.actor, { projectId: mine.id, title: `Leer ${u}`, content: "" });
    const archived = await makeProject(me.user.id);
    await createNote(me.actor, { projectId: archived.id, title: `Archiv ${u}`, content: "alt" });
    await setProjectArchived(me.actor, archived.id, true);
    const hidden = await makeProject(me.user.id);
    await createNote(me.actor, { projectId: hidden.id, title: `Versteckt ${u}`, content: "weg" });
    await setProjectHidden(me.actor, hidden.id, true);

    const allowed = new Set([good.id, goodLink.id, inShared.id]);
    const seen = new Set<string>();
    for (let shift = 0; shift < 30; shift++) {
      const f = await pickFind(me.actor, { now: NOW, shift });
      expect(f).not.toBeNull();
      expect(allowed.has(f!.id)).toBe(true);
      seen.add(f!.id);
    }
    // Alle drei kommen über „Anderes zeigen“ irgendwann dran; Gesperrtes nie.
    expect(seen).toEqual(allowed);
    expect(seen.has(lost.id)).toBe(false);

    // Stabil am selben Tag (auch abends), „Anderes zeigen“ zeigt etwas anderes.
    const first = await pickFind(me.actor, { now: NOW });
    expect((await pickFind(me.actor, { now: new Date("2030-12-10T21:30:00Z") }))?.id).toBe(first!.id);
    for (let shift = 1; shift < 10; shift++) {
      const a = await pickFind(me.actor, { now: NOW, shift: shift - 1 });
      const b = await pickFind(me.actor, { now: NOW, shift });
      expect(b!.id).not.toBe(a!.id);
    }

    // Inhalt: Titel, Ort, Textanfang ohne Markdown.
    const all = await Promise.all(Array.from({ length: 30 }, (_, s) => pickFind(me.actor, { now: NOW, shift: s })));
    const note = all.find((f) => f?.id === good.id)!;
    expect(note).toMatchObject({ type: "NOTE", title: `Gute Notiz ${u}`, projectName: mine.name, topicName: "privat", excerpt: "Ein wichtiger Gedanke über den Garten." });
    expect(note.href).toContain(`/notizen/${good.id}`);
    expect(all.find((f) => f?.id === goodLink.id)).toMatchObject({ type: "BOOKMARK", excerpt: "Rezept für Brot" });
    // Nichts aus dem gesperrten Topic sickert durch.
    expect(JSON.stringify(all)).not.toContain("Gesperrt");
  });

  it("Fundstück: ohne Kandidaten nichts; fremde Person sieht meine nie; Notiz nur aus Leerzeichen übersprungen", async () => {
    const me = await makeUser();
    const stranger = await makeUser();
    const p = await makeProject(me.user.id);
    await createNote(me.actor, { projectId: p.id, title: "Nur Zeichen", content: "   \n---\n" });
    expect(await pickFind(me.actor, { now: NOW })).toBeNull();
    await createNote(me.actor, { projectId: p.id, title: "Meins", content: "Text" });
    expect(await pickFind(stranger.actor, { now: NOW })).toBeNull();
    for (let shift = 0; shift < 5; shift++) expect((await pickFind(me.actor, { now: NOW, shift }))?.title).toBe("Meins");
  });

  it("Fundstück: einzeln archivierte Notiz und Inhalte eines archivierten Topics bleiben außen vor", async () => {
    const me = await makeUser();
    const p = await makeProject(me.user.id);
    const topic = await prisma.topic.create({ data: { projectId: p.id, name: "Alt", slug: `alt-${randomUUID().slice(0, 8)}` } });
    const single = await createNote(me.actor, { projectId: p.id, title: "Einzeln archiviert", content: "Text" });
    await createNote(me.actor, { projectId: p.id, topicId: topic.id, title: "Im archivierten Topic", content: "Text" });
    await prisma.note.update({ where: { id: single.id }, data: { archivedAt: new Date() } });
    await prisma.topic.update({ where: { id: topic.id }, data: { archivedAt: new Date() } });
    expect(await pickFind(me.actor, { now: NOW })).toBeNull();
    // Wiederhergestellt sind beide wieder Kandidaten.
    await prisma.note.update({ where: { id: single.id }, data: { archivedAt: null } });
    await prisma.topic.update({ where: { id: topic.id }, data: { archivedAt: null } });
    const titles = new Set<string>();
    for (let shift = 0; shift < 4; shift++) titles.add((await pickFind(me.actor, { now: NOW, shift }))?.title ?? "");
    expect(titles).toEqual(new Set(["Einzeln archiviert", "Im archivierten Topic"]));
  });

  it("Zähler der Navigation: ruhig keine Zahlen und kein App-Abzeichen, sonst wie bisher", async () => {
    const me = await namedUser();
    const project = await makeProject(me.user.id);
    await createNote(me.actor, { projectId: project.id, title: "Haus", content: `- [ ] Alt bis @2.12.2030 @${me.name}\n- [ ] Jetzt am @10.12.2030 @${me.name}\n` });
    await prisma.reminderSettings.upsert({ where: { userId: me.user.id }, create: { userId: me.user.id, appBadge: true }, update: { appBadge: true } });
    const full = await navTaskCountsFor(me.actor, "alles", NOW);
    expect(full).toMatchObject({ dueToday: 1, overdueAll: 1, overdue: 1, appBadge: true });
    expect(await navTaskCountsFor(me.actor, "ruhig", NOW)).toEqual({ dueToday: 0, overdueAll: 0, overdue: 0, appBadge: false });
  });
});

describe.skipIf(!hasTestDb)("Schalter „Ähnliches anzeigen“ mit Datenbank", () => {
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

  beforeEach(() => {
    resetRateLimits();
    session.actor = null;
  });

  it("aus: kein Abschnitt auf der Detailseite, API meldet „off“ ohne Treffer; an: wie bisher", async () => {
    const owner = await makeUser();
    const project = await makeProject(owner.user.id);
    const words = Array.from({ length: 20 }, () => randomBytes(4).toString("hex")).join(" ");
    const text = `Heizung ${words} entlüften Ventil öffnen`;
    const source = await createNote(owner.actor, { projectId: project.id, title: "Heizung entlüften", content: text });
    const twin = await createNote(owner.actor, { projectId: project.id, title: "Heizung entlüften Anleitung", content: text });
    await runIndexJob("NOTE", source.id, { embed: fakeEmbed });
    await runIndexJob("NOTE", twin.id, { embed: fakeEmbed });

    const ask = async () => {
      const res = await similarGet(new Request(`http://localhost/api/aehnliches?type=NOTE&id=${source.id}`));
      return { status: res.status, body: (await res.json()) as { state: string; items: Array<{ id: string }> } };
    };
    session.actor = owner.actor;
    const on = await ask();
    expect(on.body.state).toBe("ready");
    expect(on.body.items.map((i) => i.id)).toContain(twin.id);
    expect(await Similar({ actor: owner.actor, type: "NOTE", id: source.id })).not.toBeNull();

    await setSimilarShown(owner.actor, false);
    expect(await ask()).toEqual({ status: 200, body: { state: "off", items: [] } });
    expect(await Similar({ actor: owner.actor, type: "NOTE", id: source.id })).toBeNull();
    // Eingaben werden weiter geprüft.
    expect((await similarGet(new Request("http://localhost/api/aehnliches?type=REPO&id=x"))).status).toBe(400);

    await setSimilarShown(owner.actor, true);
    expect((await ask()).body.items.map((i) => i.id)).toContain(twin.id);
  });
});
