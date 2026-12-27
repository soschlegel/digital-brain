/**
 * Private Projekte: Ein Admin ohne Eigentum/Mitgliedschaft sieht nichts
 * (Listen, Inhalte, Suche, Benutzerverwaltung), erfährt nur Name,
 * Eigentümer und Anlagedatum und kann nach Namensbestätigung löschen.
 * Privat schalten darf nur der Eigentümer.
 */
import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  listHiddenPrivateProjects,
  listVisibleProjects,
  readableScope,
  readableWhere,
  requireContentRole,
  requireProjectView,
} from "@/lib/access";
import { actorFromApiKey, createApiKey } from "@/lib/auth/api-keys";
import { createNote, getNote } from "@/lib/content/notes";
import { AccessDeniedError, NotFoundError, ValidationError } from "@/lib/errors";
import { createEndpoint, updateEndpoint, type EndpointInput } from "@/lib/llm/endpoints";
import { prisma } from "@/lib/prisma";
import { createProject, deletePrivateProjectAsAdmin, deleteProject, setProjectMember, setProjectPrivacy } from "@/lib/projects/service";
import { runIndexJob } from "@/lib/rag/indexing";
import { searchHits as search } from "./search-hits";
import { getUserAssignments, resetUserTopicOverrides, setUserProjectRole, setUserTopicRole } from "@/lib/users/assignments";

import { hasTestDb, makeProject, makeUser } from "./helpers";

/** Fach (0–383), in das `fakeVector` ein Wort zählt. */
function bucket(word: string): number {
  let h = 7;
  for (const c of word) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 384;
}

/** Deterministisches „Embedding“ wie in content-rag.db.test.ts — ohne Modell. */
function fakeVector(text: string): number[] {
  const v = new Array<number>(384).fill(0);
  for (const w of text.toLowerCase().replace(/^(query|passage): /, "").match(/[\p{L}\p{N}]+/gu) ?? []) v[bucket(w)] += 1;
  const n = Math.hypot(...v);
  return n === 0 ? v.map((_, i) => (i === 0 ? 1 : 0)) : v.map((x) => x / n);
}

/** Ein anderes Wort im selben Fach: für `fakeVector` gleichbedeutend, im Volltext verschieden. */
function sameMeaning(word: string): string {
  for (let i = 0; ; i++) if (bucket(`fremd${i}`) === bucket(word)) return `fremd${i}`;
}

async function makePrivate(ownerId: string, topics: string[] = ["a", "b"]) {
  const p = await makeProject(ownerId, topics);
  await prisma.project.update({ where: { id: p.id }, data: { isPrivate: true } });
  return p;
}

describe.skipIf(!hasTestDb)("Private Projekte", () => {
  it("Admin ohne Mitgliedschaft: kein Projekt, keine Inhalte, kein Lesefilter, keine Suche", async () => {
    const { user: owner, actor: ownerActor } = await makeUser();
    const { actor: admin } = await makeUser("ADMIN");
    const project = await makePrivate(owner.id);
    const open = await makeProject(owner.id);
    const word = `okapi${randomBytes(4).toString("hex")}`;
    const secretTitle = `Geheim ${randomBytes(4).toString("hex")}`;
    const n = await createNote(ownerActor, { projectId: project.id, topicId: project.topics[0].id, title: secretTitle, content: `Der ${word} wohnt hier.` });
    const embed = async (texts: string[]) => texts.map(fakeVector);
    await runIndexJob("NOTE", n.id, { embed });
    // Lesbares von anderen, das der Suche nach `word` als Bedeutungstreffer gilt. In der gemeinsamen
    // Testdatenbank liegt so etwas zufällig (Issue #147); hier immer, damit die Prüfung es aushalten muss.
    const twin = sameMeaning(word);
    const { user: other, actor: otherActor } = await makeUser();
    const elsewhere = await makeProject(other.id);
    const foreign = await createNote(otherActor, { projectId: elsewhere.id, title: twin, content: `${twin} ${twin}` });
    await runIndexJob("NOTE", foreign.id, { embed });

    const visible = (await listVisibleProjects(admin)).map((v) => v.project.id);
    expect(visible).not.toContain(project.id);
    expect(visible).toContain(open.id);
    await expect(requireProjectView(admin, project.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(requireContentRole(admin, { projectId: project.id }, "VIEWER")).rejects.toBeInstanceOf(NotFoundError);
    await expect(requireContentRole(admin, { projectId: project.id, topicId: project.topics[0].id }, "VIEWER")).rejects.toBeInstanceOf(NotFoundError);
    await expect(getNote(admin, n.id)).rejects.toBeInstanceOf(NotFoundError);

    const scope = await readableScope(admin);
    expect(scope.projectIds).not.toContain(project.id);
    expect(scope.topicIds).not.toContain(project.topics[0].id);
    const notes = await prisma.note.findMany({ where: { AND: [await readableWhere(admin), { projectId: project.id }] } });
    expect(notes).toHaveLength(0);

    const deps = { embedQuery: async (q: string) => fakeVector(q) };
    // Der Admin sucht wirklich über Fremdes (sonst bewiese die Prüfung nichts), bekommt aus dem privaten
    // Projekt aber nichts: weder Ort noch Id noch Titel noch Textstück. Der Volltexttreffer auf das nur dort
    // stehende Wort stünde ganz vorn, läge also nie hinter der Grenze der Liste.
    const found = await search(admin, { query: word, limit: 50 }, deps);
    expect(found.length).toBeGreaterThan(0);
    expect((await search(admin, { query: word, projectId: elsewhere.id }, deps)).map((h) => h.sourceId)).toEqual([foreign.id]);
    expect(found.filter((h) => h.projectId === project.id)).toEqual([]);
    for (const secret of [project.id, project.slug, n.id, secretTitle, word]) expect(JSON.stringify(found)).not.toContain(secret);
    // Nur in diesem Projekt gesucht, stört nichts Fremdes: gar kein Treffer.
    expect(await search(admin, { query: word, projectId: project.id }, deps)).toEqual([]);
    expect((await search(ownerActor, { query: word }, deps)).map((h) => h.sourceId)).toEqual([n.id]);

    // API-Key des Admins mit (früher angelegtem) Projekt-Scope: ebenfalls nichts.
    await prisma.project.update({ where: { id: project.id }, data: { isPrivate: false } });
    const key = await createApiKey(admin, { name: "alt", expiresAt: null, scopes: [{ projectId: project.id, access: "READ" }] });
    await prisma.project.update({ where: { id: project.id }, data: { isPrivate: true } });
    const keyActor = (await actorFromApiKey(key.secret))!;
    expect((await listVisibleProjects(keyActor)).map((v) => v.project.id)).not.toContain(project.id);
    // Hier gilt „gar kein Treffer“: Der Key reicht nur in dieses Projekt, Fremdes liest er nie.
    expect(await search(keyActor, { query: word }, deps)).toEqual([]);
  });

  it("Admin als Mitglied: genau seine Rolle, keine Verwaltung", async () => {
    const { user: owner, actor: ownerActor } = await makeUser();
    const { actor: admin } = await makeUser("ADMIN");
    const project = await makePrivate(owner.id);
    await setProjectMember(ownerActor, project.id, admin.userId, "VIEWER");
    const view = await requireProjectView(admin, project.id);
    expect(view.role).toBe("VIEWER");
    expect(view.canManage).toBe(false);
    await expect(requireContentRole(admin, { projectId: project.id }, "EDITOR")).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(deleteProject(admin, project.id)).rejects.toBeInstanceOf(AccessDeniedError);
    // Wer Mitglied ist, steht nicht in der Liste „verborgener“ Projekte.
    expect((await listHiddenPrivateProjects(admin)).map((p) => p.id)).not.toContain(project.id);
  });

  it("Admin-Liste: nur Id, Name, Eigentümer, Anlagedatum — nur für Admins über Web", async () => {
    const { user: owner } = await makeUser();
    const { actor: admin } = await makeUser("ADMIN");
    const { actor: user } = await makeUser();
    const project = await makePrivate(owner.id);
    const open = await makeProject(owner.id);
    const list = await listHiddenPrivateProjects(admin);
    const hit = list.find((p) => p.id === project.id)!;
    expect(hit).toBeDefined();
    expect(Object.keys(hit).sort()).toEqual(["createdAt", "id", "name", "owner"]);
    expect(Object.keys(hit.owner).sort()).toEqual(["email", "name"]);
    expect(hit.owner.email).toBe(owner.email);
    expect(list.map((p) => p.id)).not.toContain(open.id);
    await expect(listHiddenPrivateProjects(user)).rejects.toBeInstanceOf(AccessDeniedError);
    const key = await createApiKey(admin, { name: "k", expiresAt: null, scopes: [], transferAccess: "SEND" });
    await expect(listHiddenPrivateProjects((await actorFromApiKey(key.secret))!)).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("Admin-Löschung: nur mit exakt eingetipptem Namen, nur private Projekte, sonst wie deleteProject", async () => {
    const { user: owner, actor: ownerActor } = await makeUser();
    const { actor: admin } = await makeUser("ADMIN");
    const { actor: user } = await makeUser();
    const project = await makePrivate(owner.id);
    await createNote(ownerActor, { projectId: project.id, title: "weg", content: "x" });
    const open = await makeProject(owner.id);

    await expect(deletePrivateProjectAsAdmin(admin, project.id, { confirmName: "falsch" })).rejects.toBeInstanceOf(ValidationError);
    await expect(deletePrivateProjectAsAdmin(admin, project.id, { confirmName: project.name.toUpperCase() })).rejects.toBeInstanceOf(ValidationError);
    await expect(deletePrivateProjectAsAdmin(user, project.id, { confirmName: project.name })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(deletePrivateProjectAsAdmin(admin, open.id, { confirmName: open.name })).rejects.toBeInstanceOf(NotFoundError);
    await expect(deletePrivateProjectAsAdmin(admin, "gibt-es-nicht", { confirmName: "x" })).rejects.toBeInstanceOf(NotFoundError);
    expect(await prisma.project.count({ where: { id: project.id } })).toBe(1);

    await deletePrivateProjectAsAdmin(admin, project.id, { confirmName: ` ${project.name} ` });
    expect(await prisma.project.count({ where: { id: project.id } })).toBe(0);
    expect(await prisma.note.count({ where: { projectId: project.id } })).toBe(0);
    const log = await prisma.auditLog.findFirst({ where: { action: "project.delete", entityId: project.id } });
    expect(log?.userId).toBe(admin.userId);
    expect(log?.details).toMatchObject({ name: project.name, privateAdminDelete: true });
  });

  it("Privat schalten: nur der Eigentümer über Web; Anlegen mit „privat“", async () => {
    const { actor: ownerActor } = await makeUser();
    const { actor: manager } = await makeUser();
    const { actor: admin } = await makeUser("ADMIN");
    const project = await createProject(ownerActor, { name: `Privat ${randomBytes(3).toString("hex")}`, isPrivate: true });
    expect(project.isPrivate).toBe(true);
    expect((await createProject(ownerActor, { name: "Offen" })).isPrivate).toBe(false);
    await setProjectMember(ownerActor, project.id, manager.userId, "MANAGER");

    await expect(setProjectPrivacy(manager, project.id, false)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(setProjectPrivacy(admin, project.id, false)).rejects.toBeInstanceOf(NotFoundError);
    const key = await createApiKey(ownerActor, { name: "k", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }] });
    await expect(setProjectPrivacy((await actorFromApiKey(key.secret))!, project.id, false)).rejects.toBeInstanceOf(AccessDeniedError);

    expect(await setProjectPrivacy(ownerActor, project.id, false)).toEqual({ changed: true });
    expect(await setProjectPrivacy(ownerActor, project.id, false)).toEqual({ changed: false });
    // Offen: Admin sieht wieder alles — aber umschalten darf er trotzdem nicht.
    expect((await requireProjectView(admin, project.id)).canManage).toBe(true);
    await expect(setProjectPrivacy(admin, project.id, true)).rejects.toBeInstanceOf(AccessDeniedError);
    const log = await prisma.auditLog.findFirst({ where: { action: "project.privacy", entityId: project.id } });
    expect(log?.details).toMatchObject({ from: true, to: false });
  });

  it("Benutzerverwaltung: private Projekte nur als Zahl, Zuweisen scheitert", async () => {
    const { user: owner, actor: ownerActor } = await makeUser();
    const { user: target } = await makeUser();
    const { actor: admin } = await makeUser("ADMIN");
    const project = await makePrivate(owner.id);
    await setProjectMember(ownerActor, project.id, target.id, "EDITOR");

    const forTarget = await getUserAssignments(admin, target.id);
    expect(forTarget.projects.map((p) => p.project.id)).not.toContain(project.id);
    expect(forTarget.hiddenPrivateCount).toBeGreaterThanOrEqual(1);
    const forOwner = await getUserAssignments(admin, owner.id);
    expect(forOwner.projects.map((p) => p.project.id)).not.toContain(project.id);

    await expect(setUserProjectRole(admin, target.id, project.id, "MANAGER")).rejects.toBeInstanceOf(NotFoundError);
    await expect(setUserProjectRole(admin, target.id, project.id, "NONE")).rejects.toBeInstanceOf(NotFoundError);
    // Sich selbst eintragen geht ebenso wenig.
    await expect(setUserProjectRole(admin, admin.userId, project.id, "VIEWER")).rejects.toBeInstanceOf(NotFoundError);
    await expect(setUserTopicRole(admin, target.id, project.topics[0].id, "MANAGER")).rejects.toBeInstanceOf(NotFoundError);
    await expect(setUserTopicRole(admin, target.id, project.topics[0].id, "INHERIT")).rejects.toBeInstanceOf(NotFoundError);
    await expect(resetUserTopicOverrides(admin, target.id, project.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await prisma.projectMember.findUnique({ where: { projectId_userId: { projectId: project.id, userId: target.id } } })).toMatchObject({ role: "EDITOR" });
    expect(await prisma.projectMember.count({ where: { projectId: project.id, userId: admin.userId } })).toBe(0);
  });

  it("Benutzerverwaltung: Admin, der das private Projekt verwaltet, sieht es — ohne Herkunft „Admin“", async () => {
    const { user: owner, actor: ownerActor } = await makeUser();
    const { user: otherAdmin } = await makeUser("ADMIN");
    const { actor: admin } = await makeUser("ADMIN");
    const project = await makePrivate(owner.id);
    await setProjectMember(ownerActor, project.id, admin.userId, "MANAGER");
    const shown = (await getUserAssignments(admin, otherAdmin.id)).projects.find((p) => p.project.id === project.id);
    expect(shown).toBeDefined();
    expect(shown!.source).toBe("none");
    expect(shown!.effective).toBe("NONE");
    expect(shown!.topics.every((t) => t.source !== "admin")).toBe(true);
  });

  it("KI-Endpunkt auf neue Adresse umgestellt: Orte in privaten Projekten stehen auf „keine KI“", async () => {
    const { user: owner } = await makeUser();
    const { actor: admin } = await makeUser("ADMIN");
    const priv = await makePrivate(owner.id, []);
    const open = await makeProject(owner.id);
    const input = (baseUrl: string): EndpointInput => ({
      name: `EP privat ${randomBytes(3).toString("hex")}`,
      provider: "OPENAI_COMPATIBLE",
      baseUrl,
      model: "m",
      location: "LOCAL",
      contextChars: 24000,
      maxOutputTokens: 512,
      timeoutSeconds: 5,
      maxConcurrent: 1,
      enabled: true,
      selectable: true,
    });
    const first = input("http://rechner-a.lan:11434/v1");
    const { id } = await createEndpoint(admin, first);
    for (const p of [priv, open]) {
      await prisma.llmAssignment.create({ data: { placeKey: `project:${p.id}`, projectId: p.id, endpointId: id, answers: true, summaries: true } });
    }
    // Nur Modell geändert: bleibt.
    expect(await updateEndpoint(admin, id, { ...first, model: "m2" })).toEqual({ privatePlacesReset: 0 });
    expect(await updateEndpoint(admin, id, { ...first, model: "m2", baseUrl: "http://rechner-b.lan:11434/v1" })).toEqual({ privatePlacesReset: 1 });
    expect(await prisma.llmAssignment.findUnique({ where: { placeKey: `project:${priv.id}` } })).toMatchObject({ endpointId: null, answers: false, summaries: false });
    expect(await prisma.llmAssignment.findUnique({ where: { placeKey: `project:${open.id}` } })).toMatchObject({ endpointId: id });
  });
});
