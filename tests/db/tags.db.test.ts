/**
 * Stichworte (lib/tags) gegen die Testdatenbank: Vergeben und Entfernen
 * ohne neue Version mit Audit, „#wort“ beim Speichern, Rechte (VIEWER,
 * Archiv) — und vor allem: Stichworte an unlesbaren Quellen sickern nirgends
 * durch (Liste, Anzahl, Vorschläge, Schnellwechsler, Stichwort-Seite, Suche,
 * MCP mit Key-Scopes). Dazu Verschieben, Löschen, Aufräumen, Export,
 * Bestand übernehmen.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it } from "vitest";

import { createApiKey } from "@/lib/auth/api-keys";
import { createBookmark, deleteBookmark, listBookmarksAtPlaces, updateBookmark } from "@/lib/bookmarks/service";
import { createFile, deleteFile, listFilesAtPlaces } from "@/lib/content/files";
import { createNote, deleteNote, listNotesAtPlaces, moveNote, saveNote } from "@/lib/content/notes";
import { AccessDeniedError, ArchivedProjectError, NotFoundError, ValidationError } from "@/lib/errors";
import { filesJson, linksJson, noteDocument } from "@/lib/export/documents";
import { exportEntries, newArchiveStats } from "@/lib/export/entries";
import { buildExportPlan } from "@/lib/export/service";
import { runOrphanCleanup } from "@/lib/maintenance/cleanup";
import { quickSwitchSearch } from "@/lib/navigation/quick-switch";
import { prisma } from "@/lib/prisma";
import { setProjectArchived } from "@/lib/projects/archive";
import { setProjectMember, setTopicMember } from "@/lib/projects/service";
import { runIndexJob } from "@/lib/rag/indexing";
import { searchHits as search } from "./search-hits";
import { adoptTextTags } from "@/lib/tags/adopt";
import { addSourceTags, editSourceTags, getSourceTags, getVisibleTag, listTaggedSources, listVisibleTags, removeSourceTag } from "@/lib/tags/service";
import { handleMcpPost, resetMcpLimits } from "@/mcp/http";

import { hasTestDb, makeProject, makeUser } from "./helpers";

const URL_MCP = "http://localhost:3462/api/mcp";

/** Deterministisches „Embedding“ (Wortbeutel) — die Tests brauchen das Modell nicht. */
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
const searchDeps = { embedQuery: async (q: string) => fakeVector(q) };

async function connect(secret: string): Promise<Client> {
  const client = new Client({ name: "vitest", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(URL_MCP), {
    fetch: (input, init) => handleMcpPost(new Request(input, init), { searchDeps }),
    requestInit: { headers: { Authorization: `Bearer ${secret}` } },
  });
  await client.connect(transport);
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown>) {
  const res = (await client.callTool({ name, arguments: args })) as CallToolResult;
  return { ...res, text: res.content.map((c) => (c.type === "text" ? c.text : "")).join("\n"), data: res.structuredContent as Record<string, unknown> | undefined };
}

/** Eindeutige Namen je Test: Stichworte sind instanzweit, die Testdatenbank teilen sich alle Tests. */
const uniq = () => randomUUID().slice(0, 6);

/**
 * Zwei Nutzer: Anna (Eigentümerin von „Familie“ mit Topics „kind“ und
 * „geheim“) und Bert (VIEWER am Projekt, aber „geheim“ für ihn gesperrt),
 * dazu Annas privates Projekt „Privat“. Stichwort „Beikost…“ an Notiz, Link
 * und Datei in verschiedenen Orten; „Geheim…“ nur in „geheim“ und im
 * privaten Projekt.
 */
async function setup() {
  const u = uniq();
  const beikost = `Beikost${u}`;
  const secret = `Geheim${u}`;
  const anna = await makeUser();
  const bert = await makeUser();
  const family = await makeProject(anna.user.id, ["geheim", "kind"]);
  const [geheim, kind] = family.topics;
  const privat = await makeProject(anna.user.id, ["privat"]);
  await prisma.project.update({ where: { id: privat.id }, data: { isPrivate: true } });
  await setProjectMember(anna.actor, family.id, bert.user.id, "VIEWER");
  await setTopicMember(anna.actor, geheim.id, bert.user.id, "NONE");

  const brei = await createNote(anna.actor, { projectId: family.id, topicId: kind.id, title: "Brei", content: `Heute Karotte #${beikost}.` });
  const link = await createBookmark(anna.actor, { projectId: family.id, url: `https://example.org/${u}`, title: "Rezepte", description: "", tags: [beikost] });
  const file = await createFile(anna.actor, { projectId: family.id, topicId: kind.id, name: `plan-${u}.txt`, content: Buffer.from("Plan"), tags: [beikost] });
  const hidden = await createNote(anna.actor, { projectId: family.id, topicId: geheim.id, title: "Versteckt", content: `#${secret} und #${beikost}` });
  const priv = await createNote(anna.actor, { projectId: privat.id, topicId: privat.topics[0].id, title: "Privat", content: `#${secret} #${beikost}` });
  return { anna, bert, family, geheim, kind, privat, brei, link, file, hidden, priv, beikost, secret, key: beikost.toLowerCase(), secretKey: secret.toLowerCase() };
}

describe.skipIf(!hasTestDb)("Stichworte mit Datenbank", () => {
  beforeEach(() => resetMcpLimits());

  it("#wort beim Anlegen, von Hand vergeben, Ort mitgeführt", async () => {
    const s = await setup();
    expect((await getSourceTags(s.anna.actor, "NOTE", s.brei.id)).map((t) => [t.name, t.fromText])).toEqual([[s.beikost, true]]);
    expect((await getSourceTags(s.anna.actor, "BOOKMARK", s.link.id)).map((t) => [t.name, t.fromText])).toEqual([[s.beikost, false]]);
    expect((await getSourceTags(s.anna.actor, "FILE", s.file.id)).map((t) => t.name)).toEqual([s.beikost]);
    const row = await prisma.sourceTag.findFirstOrThrow({ where: { sourceType: "NOTE", sourceId: s.brei.id } });
    expect([row.projectId, row.topicId, row.key]).toEqual([s.family.id, s.kind.id, s.key]);
  });

  it("Vergeben/Entfernen: keine neue Version, updatedAt bleibt, Audit; Grenzen und Regeln", async () => {
    const s = await setup();
    const before = await prisma.note.findUniqueOrThrow({ where: { id: s.brei.id } });
    const r = await addSourceTags(s.anna.actor, "NOTE", s.brei.id, ["Karotte", "karotte", " KAROTTE "]);
    expect(r.changed).toBe(true);
    expect(r.tags.map((t) => t.name)).toEqual([s.beikost, "Karotte"]);
    const after = await prisma.note.findUniqueOrThrow({ where: { id: s.brei.id } });
    expect(after.version).toBe(before.version);
    expect(after.updatedAt.getTime()).toBe(before.updatedAt.getTime());
    expect(await prisma.noteVersion.count({ where: { noteId: s.brei.id } })).toBe(1);
    expect(await prisma.auditLog.findMany({ where: { action: "tag.add", entityId: s.brei.id }, select: { details: true } })).toEqual([
      { details: expect.objectContaining({ tags: ["Karotte"] }) },
    ]);
    // Gleiches noch einmal: nichts.
    expect((await addSourceTags(s.anna.actor, "NOTE", s.brei.id, ["KAROTTE"])).changed).toBe(false);
    // Entfernen per Schlüssel oder Schreibweise.
    expect((await removeSourceTag(s.anna.actor, "NOTE", s.brei.id, "KaRoTTe")).changed).toBe(true);
    expect(await prisma.auditLog.count({ where: { action: "tag.remove", entityId: s.brei.id } })).toBe(1);
    expect((await removeSourceTag(s.anna.actor, "NOTE", s.brei.id, "gibtsnicht")).changed).toBe(false);
    // Regeln: Komma, Länge, höchstens 20.
    await expect(addSourceTags(s.anna.actor, "NOTE", s.brei.id, ["a,b"])).rejects.toBeInstanceOf(ValidationError);
    await expect(addSourceTags(s.anna.actor, "NOTE", s.brei.id, ["x".repeat(41)])).rejects.toBeInstanceOf(ValidationError);
    await expect(addSourceTags(s.anna.actor, "NOTE", s.brei.id, Array.from({ length: 20 }, (_, i) => `t${i}`))).rejects.toThrow(/Höchstens 20/);
    expect((await getSourceTags(s.anna.actor, "NOTE", s.brei.id)).length).toBe(1);
  });

  it("Rechte: VIEWER darf nicht, Fremde sehen nichts, im Archiv niemand", async () => {
    const s = await setup();
    await expect(addSourceTags(s.bert.actor, "NOTE", s.brei.id, ["x"])).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(removeSourceTag(s.bert.actor, "NOTE", s.brei.id, s.key)).rejects.toBeInstanceOf(AccessDeniedError);
    // Unlesbar = nicht gefunden (auch für Lesen).
    await expect(getSourceTags(s.bert.actor, "NOTE", s.hidden.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(addSourceTags(s.bert.actor, "NOTE", s.priv.id, ["x"])).rejects.toBeInstanceOf(NotFoundError);
    await setProjectArchived(s.anna.actor, s.family.id, true);
    await expect(addSourceTags(s.anna.actor, "NOTE", s.brei.id, ["x"])).rejects.toBeInstanceOf(ArchivedProjectError);
    await expect(removeSourceTag(s.anna.actor, "FILE", s.file.id, s.key)).rejects.toBeInstanceOf(ArchivedProjectError);
    // Lesen bleibt.
    expect((await getSourceTags(s.anna.actor, "FILE", s.file.id)).length).toBe(1);
  });

  it("Nicht durchsickern: Namen und Anzahlen nur über lesbare Quellen (Liste, Seite, Vorschläge, Schnellwechsler)", async () => {
    const s = await setup();
    const admin = await makeUser("ADMIN");
    const stranger = await makeUser();
    // Anna sieht alles: Beikost an 5 Quellen, Geheim an 2.
    const annas = await listVisibleTags(s.anna.actor, { query: s.beikost });
    expect(annas).toEqual([{ key: s.key, name: s.beikost, count: 5 }]);
    expect((await getVisibleTag(s.anna.actor, s.secret))?.count).toBe(2);

    // Bert: nur Notiz (kind), Link (Projekt), Datei (kind) — weder das versteckte Topic noch das private Projekt.
    expect(await listVisibleTags(s.bert.actor, { query: s.beikost })).toEqual([{ key: s.key, name: s.beikost, count: 3 }]);
    expect(await listVisibleTags(s.bert.actor, { query: s.secret })).toEqual([]);
    expect((await listVisibleTags(s.bert.actor, { limit: 1000 })).some((t) => t.key === s.secretKey)).toBe(false);
    expect(await getVisibleTag(s.bert.actor, s.secret)).toBeNull();
    const bertItems = await listTaggedSources(s.bert.actor, { tags: [s.beikost] });
    expect(bertItems.total).toBe(3);
    expect(bertItems.items.map((i) => i.id).sort()).toEqual([s.brei.id, s.link.id, s.file.id].sort());
    // Auch die übrigen Stichworte einer sichtbaren Quelle sind nur die eigenen.
    expect(bertItems.items.every((i) => i.tags.every((t) => t.key === s.key))).toBe(true);
    expect((await listTaggedSources(s.bert.actor, { tags: [s.secret] })).total).toBe(0);
    // Schnellwechsler: Stichwort-Treffer nur sichtbar.
    expect((await quickSwitchSearch(s.bert.actor, { q: s.secret })).filter((h) => h.type === "TAG")).toEqual([]);
    expect((await quickSwitchSearch(s.bert.actor, { q: s.beikost })).filter((h) => h.type === "TAG").map((h) => [h.title, h.place])).toEqual([[s.beikost, "3 Einträge"]]);

    // Admin: sieht das nicht-private Projekt, aber nicht das private (Anzahl 4 statt 5).
    expect((await getVisibleTag(admin.actor, s.beikost))?.count).toBe(4);
    expect((await getVisibleTag(admin.actor, s.secret))?.count).toBe(1);
    // Fremde: gar nichts.
    expect(await listVisibleTags(stranger.actor, { query: s.beikost })).toEqual([]);
    expect(await getVisibleTag(stranger.actor, s.beikost)).toBeNull();
    expect((await listTaggedSources(stranger.actor, { tags: [s.beikost] })).total).toBe(0);

    // Anzeige: Schreibweise der ältesten SICHTBAREN Zuordnung — eine ältere fremde verrät sich nicht.
    const carl = await makeUser();
    const carlP = await makeProject(carl.user.id);
    const lower = `rezept${uniq()}`;
    await createNote(s.anna.actor, { projectId: s.privat.id, title: "x", content: `#${lower.toUpperCase()}` });
    await createNote(carl.actor, { projectId: carlP.id, title: "y", content: `#${lower}` });
    expect((await getVisibleTag(carl.actor, lower))?.name).toBe(lower);
    expect((await getVisibleTag(s.anna.actor, lower))?.name).toBe(lower.toUpperCase());
  });

  it("Verschieben trägt den Ort mit (Rechtefilter greift sofort), Löschen nimmt die Zuordnungen mit", async () => {
    const s = await setup();
    // Notiz ins gesperrte Topic: Bert sieht sie (und ihr Stichwort) nicht mehr.
    await moveNote(s.anna.actor, s.brei.id, { topicId: s.geheim.id });
    expect((await prisma.sourceTag.findFirstOrThrow({ where: { sourceType: "NOTE", sourceId: s.brei.id } })).topicId).toBe(s.geheim.id);
    expect((await getVisibleTag(s.bert.actor, s.beikost))?.count).toBe(2);
    // In ein anderes Projekt: Stichworte bleiben.
    await moveNote(s.anna.actor, s.brei.id, { projectId: s.privat.id, topicId: null });
    expect((await getSourceTags(s.anna.actor, "NOTE", s.brei.id)).map((t) => t.name)).toEqual([s.beikost]);
    expect((await prisma.sourceTag.findFirstOrThrow({ where: { sourceType: "NOTE", sourceId: s.brei.id } })).projectId).toBe(s.privat.id);

    await deleteNote(s.anna.actor, s.brei.id);
    await deleteBookmark(s.anna.actor, s.link.id);
    await deleteFile(s.anna.actor, s.file.id);
    expect(await prisma.sourceTag.count({ where: { sourceId: { in: [s.brei.id, s.link.id, s.file.id] } } })).toBe(0);
    // Projekt löschen: Kaskade.
    await prisma.project.delete({ where: { id: s.privat.id } });
    expect(await prisma.sourceTag.count({ where: { sourceId: s.priv.id } })).toBe(0);
  });

  it("Aufräumen entfernt Zuordnungen ohne Quelle", async () => {
    const s = await setup();
    await prisma.sourceTag.create({
      data: { sourceType: "NOTE", sourceId: `weg-${uniq()}`, key: "x", name: "x", projectId: s.family.id, createdAt: new Date(Date.now() - 2 * 3600_000) },
    });
    const r = await runOrphanCleanup({ orphanMinAgeMs: 60_000 });
    if (r.skipped) return; // Datenordner gehört einer anderen Datenbank — dann prüft das der Wartungstest.
    expect(r.tags).toBeGreaterThanOrEqual(1);
    expect(await prisma.sourceTag.count({ where: { sourceId: { startsWith: "weg-" }, projectId: s.family.id } })).toBe(0);
  });

  it("#wort beim Speichern: kommt hinzu, Zwischenstände verschwinden, von Hand vergebene bleiben", async () => {
    const s = await setup();
    const n = await createNote(s.anna.actor, { projectId: s.family.id, title: "Tagebuch", content: "Start", tags: ["Handarbeit"] });
    // Automatisch gespeicherter Zwischenstand mit halbem Wort.
    let v = (await saveNote(s.anna.actor, n.id, { content: "Heute #Kür", autosave: true })).note.version;
    expect((await getSourceTags(s.anna.actor, "NOTE", n.id)).map((t) => t.name)).toEqual(["Handarbeit", "Kür"]);
    v = (await saveNote(s.anna.actor, n.id, { content: "Heute #Kürbis und `#code`", baseVersion: v })).note.version;
    expect((await getSourceTags(s.anna.actor, "NOTE", n.id)).map((t) => [t.name, t.fromText])).toEqual([
      ["Handarbeit", false],
      ["Kürbis", true],
    ]);
    // Von Hand vergeben, dann im Text: bleibt „von Hand“; Text ohne #wort entfernt nur die aus dem Text.
    await addSourceTags(s.anna.actor, "NOTE", n.id, ["kürbis"]);
    await saveNote(s.anna.actor, n.id, { content: "Stichworte: Garten, Herbst\n\nnichts mehr", baseVersion: v });
    expect((await getSourceTags(s.anna.actor, "NOTE", n.id)).map((t) => [t.name, t.fromText])).toEqual([
      ["Garten", true],
      ["Handarbeit", false],
      ["Herbst", true],
      ["Kürbis", false],
    ]);
    // Text bleibt unverändert.
    expect((await prisma.note.findUniqueOrThrow({ where: { id: n.id } })).content).toBe("Stichworte: Garten, Herbst\n\nnichts mehr");
    // Link: #wort in der Beschreibung.
    const r = await updateBookmark(s.anna.actor, s.link.id, { description: "Tolle Seite #Rezept" });
    expect(r.changed).toBe(true);
    expect((await getSourceTags(s.anna.actor, "BOOKMARK", s.link.id)).map((t) => t.name)).toEqual([s.beikost, "Rezept"]);
  });

  it("Bestand übernehmen: Knopf je Projekt (nur Verwaltung), Inhalt unverändert", async () => {
    const s = await setup();
    const n = await createNote(s.anna.actor, { projectId: s.family.id, title: "Alt", content: "ohne" });
    // Wie eine Notiz von vor dem Update: #wort im Text, aber noch keine Zuordnung.
    await prisma.note.update({ where: { id: n.id }, data: { content: "Alt #Bestand" } });
    expect(await getSourceTags(s.anna.actor, "NOTE", n.id)).toEqual([]);
    await expect(adoptTextTags(s.bert.actor, s.family.id)).rejects.toBeInstanceOf(AccessDeniedError);
    const r = await adoptTextTags(s.anna.actor, s.family.id);
    expect(r.changed).toBeGreaterThanOrEqual(1);
    expect((await getSourceTags(s.anna.actor, "NOTE", n.id)).map((t) => t.name)).toEqual(["Bestand"]);
    expect((await prisma.note.findUniqueOrThrow({ where: { id: n.id } })).version).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: "tag.adopt", entityId: s.family.id } })).toBe(1);
  });

  it("Listen mit Stichwort-Filter und Suche mit Stichwort (gleicher Rechtefilter)", async () => {
    const s = await setup();
    const places = { projectId: s.family.id, topicIds: [null, s.kind.id], skip: 0, take: 50 };
    const other = await createNote(s.anna.actor, { projectId: s.family.id, topicId: s.kind.id, title: "Karotte ohne Stichwort", content: "Karotte" });
    expect((await listNotesAtPlaces(s.bert.actor, places, { tags: [s.beikost] })).items.map((n) => n.id)).toEqual([s.brei.id]);
    expect((await listBookmarksAtPlaces(s.bert.actor, places, { tags: [s.beikost] })).items.map((b) => b.id)).toEqual([s.link.id]);
    expect((await listFilesAtPlaces(s.bert.actor, places, { tags: [s.beikost] })).items.map((f) => f.id)).toEqual([s.file.id]);
    expect((await listNotesAtPlaces(s.bert.actor, places, { tags: [s.beikost, "gibtsnicht"] })).total).toBe(0);

    const embed = async (t: string[]) => t.map(fakeVector);
    for (const id of [s.brei.id, other.id, s.hidden.id]) await runIndexJob("NOTE", id, { embed });
    const plain = await search(s.bert.actor, { query: "Karotte" }, { ...searchDeps, minSimilarity: 0 });
    expect(new Set(plain.map((h) => h.sourceId))).toEqual(new Set([s.brei.id, other.id]));
    const filtered = await search(s.bert.actor, { query: "Karotte", tags: [s.beikost] }, { ...searchDeps, minSimilarity: 0 });
    expect(filtered.map((h) => h.sourceId)).toEqual([s.brei.id]);
    // Versteckte Notiz trägt das Stichwort auch — bleibt für Bert trotzdem unsichtbar.
    const anna = await search(s.anna.actor, { query: s.secret, tags: [s.beikost] }, { ...searchDeps, minSimilarity: 0 });
    expect(anna.map((h) => h.sourceId)).toContain(s.hidden.id);
    expect((await search(s.bert.actor, { query: s.secret, tags: [s.beikost] }, { ...searchDeps, minSimilarity: 0 })).map((h) => h.sourceId)).not.toContain(s.hidden.id);
  });

  it("MCP: list_tags/list_tagged nur Sichtbares (Key-Scope), Filter, Lesen und Setzen ohne neue Version", async () => {
    const s = await setup();
    // Key von Anna nur für das Topic „kind“: sieht weder das private Projekt noch „geheim“ noch den Link am Projekt.
    const kindKey = await connect(
      (await createApiKey(s.anna.actor, { name: "kind", expiresAt: null, scopes: [{ topicId: s.kind.id, access: "READ" }] })).secret,
    );
    const tags = await call(kindKey, "list_tags", { query: s.beikost });
    expect(tags.isError).toBeFalsy();
    expect((tags.data?.tags as Array<{ name: string; count: number }>).map((t) => [t.name, t.count])).toEqual([[s.beikost, 2]]);
    expect(tags.text).toContain("<<<DATA");
    const none = await call(kindKey, "list_tags", { query: s.secret });
    expect(none.text).not.toContain("<<<DATA");
    expect((none.data?.tags as unknown[]).length).toBe(0);
    const tagged = await call(kindKey, "list_tagged", { tags: [s.beikost] });
    expect((tagged.data?.items as Array<{ id: string }>).map((i) => i.id).sort()).toEqual([s.brei.id, s.file.id].sort());
    expect((await call(kindKey, "list_tagged", { tags: [s.secret] })).data?.total).toBe(0);

    // Bert mit Schreib-Key am Projekt (Rolle VIEWER → nur lesen): list_notes mit Filter, get_note zeigt Stichworte.
    const bertKey = await connect((await createApiKey(s.bert.actor, { name: "b", expiresAt: null, scopes: [{ projectId: s.family.id, access: "WRITE" }] })).secret);
    const notes = await call(bertKey, "list_notes", { project: s.family.slug, tags: [s.beikost.toUpperCase()] });
    expect((notes.data?.notes as Array<{ id: string; tags: Array<{ name: string }> }>).map((n) => [n.id, n.tags.map((t) => t.name)])).toEqual([[s.brei.id, [s.beikost]]]);
    expect((await call(bertKey, "get_note", { note_id: s.brei.id })).text).toContain(`tags: "${s.beikost}"`);
    // Nur Leserecht am Ort: Schreibwerkzeuge gibt es für diesen Key gar nicht.
    expect((await bertKey.listTools()).tools.map((t) => t.name)).not.toContain("update_tags");
    expect((await call(bertKey, "list_tags", { query: s.secret })).data?.tags).toEqual([]);
    const searched = await call(bertKey, "search", { query: "Karotte", tags: [s.beikost] });
    expect(searched.isError).toBeFalsy();

    // Anna mit Schreib-Key: create_note mit tags, update_note nur Stichworte (keine Version), base_version zählt.
    const annaKey = await connect((await createApiKey(s.anna.actor, { name: "a", expiresAt: null, scopes: [{ projectId: s.family.id, access: "WRITE" }] })).secret);
    const created = await call(annaKey, "create_note", { project: s.family.slug, title: "Neu", content: "Text #Hashtag", tags: ["Von Hand"] });
    const id = created.data?.id as string;
    expect((created.data?.tags as Array<{ name: string }>).map((t) => t.name)).toEqual(["Hashtag", "Von Hand"]);
    const upd = await call(annaKey, "update_note", { note_id: id, base_version: 1, add_tags: ["Neu dazu"], remove_tags: ["von hand"] });
    expect(upd.isError).toBeFalsy();
    expect(upd.data?.version).toBe(1);
    expect((upd.data?.tags as Array<{ name: string }>).map((t) => t.name)).toEqual(["Hashtag", "Neu dazu"]);
    expect((await call(annaKey, "update_note", { note_id: id, base_version: 7, tags: [] })).text).toContain("[CONFLICT]");
    const set = await call(annaKey, "update_note", { note_id: id, base_version: 1, tags: ["Nur das"] });
    expect((set.data?.tags as Array<{ name: string }>).map((t) => t.name)).toEqual(["Nur das"]);
    expect((await call(annaKey, "update_note", { note_id: id, base_version: 1, tags: ["a"], add_tags: ["b"] })).text).toContain("[VALIDATION]");
    // Datei über update_tags, Link über update_link.
    expect((await call(annaKey, "update_tags", { type: "file", id: s.file.id, add_tags: ["Plan"] })).data?.changed).toBe(true);
    const link = await call(annaKey, "update_link", { link_id: s.link.id, base_version: 1, remove_tags: [s.beikost] });
    expect(link.data?.tags).toEqual([]);
    expect(link.data?.version).toBe(1);
    // Archiv: Schreiben gesperrt.
    await setProjectArchived(s.anna.actor, s.family.id, true);
    // Archiv: der Key bekommt keine Schreibwerkzeuge mehr, der Dienst sperrt selbst.
    const res = await call(annaKey, "update_tags", { type: "note", id, add_tags: ["z"] });
    expect(res.isError).toBe(true);
    await expect(editSourceTags(s.anna.actor, "NOTE", id, { add: ["z"] })).rejects.toBeInstanceOf(ArchivedProjectError);
  });

  it("Export: Stichworte im Kopf der Notiz, in links.json und dateien.json", async () => {
    const s = await setup();
    const plan = await buildExportPlan(s.anna.actor, { projectId: s.family.id });
    const place = plan.places.find((p) => p.topicId === s.kind.id)!;
    const note = place.notes.find((n) => n.id === s.brei.id)!;
    expect(note.tags).toEqual([s.beikost]);
    expect(noteDocument(note, "x")).toContain(`tags: ["${s.beikost}"]`);
    const root = plan.places.find((p) => p.topicId === null)!;
    expect(JSON.parse(linksJson(root))[0].tags).toEqual([s.beikost]);
    // Dateien: eigene Datei je Ort, Pfad relativ dazu; das Original bleibt unverändert.
    expect(place.filesJson).toBe(`${place.dir}/dateien.json`);
    expect(JSON.parse(filesJson(place))).toEqual([{ id: s.file.id, name: s.file.name, path: `dateien/${s.file.name}`, tags: [s.beikost] }]);
    // Gemeinsame Eintragsliste von ZIP und Sicherung nach GitHub.
    const paths = exportEntries(plan, newArchiveStats(), { target: "git" }).map((e) => e.path);
    expect(paths).toContain(place.filesJson);
    expect(paths).toHaveLength(plan.entries);
    // Ohne Stichworte an Dateien gibt es sie nicht (bisherige Exporte bleiben gleich).
    expect(root.filesJson).toBeNull();
    // Ohne Stichworte: Kopf wie bisher (keine Zeile).
    expect(noteDocument({ ...note, tags: [] }, "x")).not.toContain("tags:");
  });
});
