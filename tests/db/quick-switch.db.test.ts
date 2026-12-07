import { describe, expect, it } from "vitest";

import type { Actor } from "@/lib/access";
import { createNote } from "@/lib/content/notes";
import { AccessDeniedError } from "@/lib/errors";
import { quickSwitchSearch } from "@/lib/navigation/quick-switch";
import { prisma } from "@/lib/prisma";

import { hasTestDb, makeProject, makeUser } from "./helpers";

/** Eindeutiges Suchwort je Lauf (die Testdatenbank wird nie geleert). */
const word = () => `Zwx${Math.random().toString(36).slice(2, 8)}`;

describe.skipIf(!hasTestDb)("Schnellwechsler: Titelsuche nur über Lesbares", () => {
  it("findet eigene Titel, nie fremde, private oder gesperrte Topics", async () => {
    const w = word();
    const { user: owner, actor } = await makeUser();
    const { actor: stranger } = await makeUser();
    const { actor: admin } = await makeUser("ADMIN");
    const { actor: member } = await makeUser();
    const project = await makeProject(owner.id, ["offen", "zu"]);
    const [offen, zu] = project.topics;
    await prisma.projectMember.create({ data: { projectId: project.id, userId: member.userId, role: "VIEWER" } });
    await prisma.topicMember.create({ data: { topicId: zu.id, userId: member.userId, role: "NONE" } });

    await createNote(actor, { projectId: project.id, title: `${w} direkt` });
    await createNote(actor, { projectId: project.id, topicId: offen.id, title: `${w} offen` });
    await createNote(actor, { projectId: project.id, topicId: zu.id, title: `${w} zu` });

    const own = await quickSwitchSearch(actor, { q: w.toLowerCase() });
    expect(own.map((h) => h.title).sort()).toEqual([`${w} direkt`, `${w} offen`, `${w} zu`]);
    const direct = own.find((h) => h.title === `${w} direkt`)!;
    expect(direct).toMatchObject({ type: "NOTE", place: project.name });
    expect(direct.href).toBe(`/projekte/${project.slug}/notizen/${direct.id}`);
    expect(own.find((h) => h.title === `${w} offen`)?.href).toContain(`/topics/${offen.slug}/notizen/`);

    // Mitglied ohne Recht am Topic „zu“: dieser Treffer fehlt.
    expect((await quickSwitchSearch(member, { q: w })).map((h) => h.title).sort()).toEqual([`${w} direkt`, `${w} offen`]);
    // Fremde finden nichts.
    expect(await quickSwitchSearch(stranger, { q: w })).toEqual([]);

    // Privates Projekt: auch Admins ohne Mitgliedschaft finden nichts.
    expect((await quickSwitchSearch(admin, { q: w })).length).toBe(3);
    await prisma.project.update({ where: { id: project.id }, data: { isPrivate: true } });
    expect(await quickSwitchSearch(admin, { q: w })).toEqual([]);
    expect((await quickSwitchSearch(actor, { q: w })).length).toBe(3);
  });

  it("Dateien, Links, Grafiken, Repos; Platzhalter % und _ sind Text; Grenze je Art", async () => {
    const w = word();
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id, []);
    const base = { projectId: project.id, createdById: owner.id };
    await prisma.bookmark.create({ data: { ...base, url: "https://example.org/", title: `${w} Link` } });
    await prisma.diagram.create({ data: { ...base, title: `${w} Grafik`, kind: "MERMAID", content: "flowchart TD" } });
    await prisma.repo.create({ data: { ...base, slug: `r-${w.toLowerCase()}`, name: `${w} Repo`, kind: "HOSTED" } });
    for (let i = 0; i < 6; i++) await createNote(actor, { projectId: project.id, title: `${w} Notiz ${i}` });
    await createNote(actor, { projectId: project.id, title: `${w} 100% fertig` });

    const hits = await quickSwitchSearch(actor, { q: w });
    const types = hits.map((h) => h.type);
    expect(types.filter((t) => t === "NOTE").length).toBe(4);
    expect(types).toEqual(expect.arrayContaining(["BOOKMARK", "DIAGRAM", "REPO"]));
    expect(hits.find((h) => h.type === "REPO")?.href).toBe(`/projekte/${project.slug}/repos/r-${w.toLowerCase()}`);
    expect(hits.find((h) => h.type === "BOOKMARK")?.href).toMatch(new RegExp(`^/projekte/${project.slug}/links/`));

    // „%“ ist kein Platzhalter: „100%“ findet nur die eine Notiz, „1_0“ nichts.
    expect((await quickSwitchSearch(actor, { q: `${w} 100%` })).map((h) => h.title)).toEqual([`${w} 100% fertig`]);
    expect(await quickSwitchSearch(actor, { q: `${w} 1_0` })).toEqual([]);
  });

  it("Eingabe geprüft; API-Keys bekommen nichts", async () => {
    const { user: owner, actor } = await makeUser();
    const project = await makeProject(owner.id, []);
    await expect(quickSwitchSearch(actor, { q: "a" })).rejects.toThrow();
    await expect(quickSwitchSearch(actor, { q: "x".repeat(101) })).rejects.toThrow();
    await expect(quickSwitchSearch(actor, {})).rejects.toThrow();
    const key: Actor = { kind: "apiKey", userId: owner.id, userRole: "USER", apiKeyId: "k", scopes: [{ projectId: project.id, access: "READ" }] };
    await expect(quickSwitchSearch(key, { q: "notiz" })).rejects.toBeInstanceOf(AccessDeniedError);
  });
});
