import { describe, expect, it } from "vitest";

import type { Actor } from "@/lib/access/types";
import { actorFromApiKey, createApiKey } from "@/lib/auth/api-keys";
import {
  AUTOSAVE_COALESCE_MS,
  createDiagram,
  getDiagram,
  getDiagramVersion,
  listDiagramVersions,
  restoreDiagramVersion,
  updateDiagramContent,
} from "@/lib/diagrams/service";
import { ConflictError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

import { hasTestDb, makeProject, makeUser } from "./helpers";

/** Gültige Excalidraw-Szene mit einem Rechteck an Position x. */
function scene(x: number): string {
  return JSON.stringify({ type: "excalidraw", version: 2, elements: [{ id: "r1", type: "rectangle", x, y: 0 }], appState: {}, files: {} });
}

async function versionNumbers(actor: Actor, id: string) {
  return (await listDiagramVersions(actor, id)).map((v) => v.version);
}

async function setup() {
  const { user, actor } = await makeUser();
  const project = await makeProject(user.id);
  const d = await createDiagram(actor, { projectId: project.id, title: "Skizze", kind: "EXCALIDRAW" });
  return { user, actor, project, d };
}

describe.skipIf(!hasTestDb)("Excalidraw: automatische Stände zusammenfassen", () => {
  it("automatische Stände desselben Autors ersetzen die letzte automatische Version; Nummer steigt trotzdem", async () => {
    const { actor, d } = await setup();
    // v1 (angelegt) ist fest → der erste automatische Stand wird eine neue Version.
    expect(await updateDiagramContent(actor, d.id, { content: scene(1), baseVersion: 1, autosave: true })).toEqual({ version: 2, changed: true, coalesced: false });
    expect(await updateDiagramContent(actor, d.id, { content: scene(2), baseVersion: 2, autosave: true })).toEqual({ version: 3, changed: true, coalesced: true });
    expect(await updateDiagramContent(actor, d.id, { content: scene(3), baseVersion: 3, autosave: true })).toMatchObject({ version: 4, coalesced: true });
    expect(await versionNumbers(actor, d.id)).toEqual([4, 1]);
    const v4 = await getDiagramVersion(actor, d.id, 4);
    expect(JSON.parse(v4.content).elements[0].x).toBe(3);
    expect(v4.autosave).toBe(true);
    expect(v4.updatedAt.getTime()).toBeGreaterThanOrEqual(v4.createdAt.getTime());
    expect((await getDiagram(actor, d.id)).version).toBe(4);
  });

  it("explizites Speichern legt immer eine neue Version an; danach beginnt eine neue automatische", async () => {
    const { actor, d } = await setup();
    await updateDiagramContent(actor, d.id, { content: scene(1), autosave: true }); // v2 (auto)
    expect(await updateDiagramContent(actor, d.id, { content: scene(2) })).toMatchObject({ version: 3, coalesced: false });
    expect(await updateDiagramContent(actor, d.id, { content: scene(3), autosave: true })).toMatchObject({ version: 4, coalesced: false });
    expect(await updateDiagramContent(actor, d.id, { content: scene(4), autosave: true })).toMatchObject({ version: 5, coalesced: true });
    expect(await versionNumbers(actor, d.id)).toEqual([5, 3, 2, 1]);
  });

  it("explizites Speichern ohne Änderung macht die automatische Version fest", async () => {
    const { actor, d } = await setup();
    await updateDiagramContent(actor, d.id, { content: scene(1), autosave: true }); // v2 (auto)
    expect(await updateDiagramContent(actor, d.id, { content: scene(1) })).toEqual({ version: 2, changed: false, coalesced: false });
    expect((await getDiagramVersion(actor, d.id, 2)).autosave).toBe(false);
    expect(await updateDiagramContent(actor, d.id, { content: scene(2), autosave: true })).toMatchObject({ version: 3, coalesced: false });
    expect(await versionNumbers(actor, d.id)).toEqual([3, 2, 1]);
  });

  it("nach Ablauf des Zeitfensters entsteht eine neue Version", async () => {
    const { actor, d } = await setup();
    await updateDiagramContent(actor, d.id, { content: scene(1), autosave: true }); // v2
    await prisma.diagramVersion.update({
      where: { diagramId_version: { diagramId: d.id, version: 2 } },
      data: { createdAt: new Date(Date.now() - AUTOSAVE_COALESCE_MS - 60_000) },
    });
    expect(await updateDiagramContent(actor, d.id, { content: scene(2), autosave: true })).toMatchObject({ version: 3, coalesced: false });
    expect(await versionNumbers(actor, d.id)).toEqual([3, 2, 1]);
  });

  it("anderer Autor, Wiederherstellen und API-Key legen immer neu an", async () => {
    const { user, actor, project, d } = await setup();
    const { actor: other } = await makeUser();
    await prisma.projectMember.create({ data: { projectId: project.id, userId: other.userId, role: "EDITOR" } });

    await updateDiagramContent(actor, d.id, { content: scene(1), autosave: true }); // v2 auto (actor)
    expect(await updateDiagramContent(other, d.id, { content: scene(2), autosave: true })).toMatchObject({ version: 3, coalesced: false });

    const key = await createApiKey(actor, { name: "w", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }] });
    const keyActor = (await actorFromApiKey(key.secret)) as Actor;
    await updateDiagramContent(actor, d.id, { content: scene(3), autosave: true }); // v4 auto (actor, neu: v3 ist von other)
    // Auch mit autosave: true ersetzt ein API-Key nie etwas (und seine Version gilt als fest).
    expect(await updateDiagramContent(keyActor, d.id, { content: scene(4), autosave: true })).toMatchObject({ version: 5, coalesced: false });
    expect((await getDiagramVersion(actor, d.id, 5)).autosave).toBe(false);

    await updateDiagramContent(actor, d.id, { content: scene(5), autosave: true }); // v6 auto
    expect(await restoreDiagramVersion(actor, d.id, 2)).toEqual({ version: 7, changed: true });
    expect(await updateDiagramContent(actor, d.id, { content: scene(6), autosave: true })).toMatchObject({ version: 8, coalesced: false });
    expect(await versionNumbers(actor, d.id)).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
    expect(user.id).toBe(actor.userId);
  });

  it("Konflikterkennung bleibt: ein zweiter Tab mit alter Basis bekommt 409 nach dem Ersetzen", async () => {
    const { actor, d } = await setup();
    await updateDiagramContent(actor, d.id, { content: scene(1), baseVersion: 1, autosave: true }); // v2
    // Tab A ersetzt v2 durch v3; Tab B kennt noch Version 2.
    await updateDiagramContent(actor, d.id, { content: scene(2), baseVersion: 2, autosave: true });
    await expect(updateDiagramContent(actor, d.id, { content: scene(9), baseVersion: 2, autosave: true })).rejects.toBeInstanceOf(ConflictError);
    await expect(updateDiagramContent(actor, d.id, { content: scene(9), baseVersion: 2 })).rejects.toBeInstanceOf(ConflictError);
    expect(JSON.parse((await getDiagram(actor, d.id)).content).elements[0].x).toBe(2);
  });

  it("Audit: automatische Stände schreiben EINEN Eintrag fort, explizites Speichern einen eigenen", async () => {
    const { actor, d } = await setup();
    await updateDiagramContent(actor, d.id, { content: scene(1), autosave: true });
    await updateDiagramContent(actor, d.id, { content: scene(2), autosave: true });
    await updateDiagramContent(actor, d.id, { content: scene(3), autosave: true });
    await updateDiagramContent(actor, d.id, { content: scene(4) });
    await updateDiagramContent(actor, d.id, { content: scene(5), autosave: true });
    const logs = await prisma.auditLog.findMany({ where: { entityId: d.id, action: "diagram.update" }, orderBy: { createdAt: "asc" } });
    expect(logs.map((l) => l.details)).toEqual([
      expect.objectContaining({ version: 4, autosave: true, replacedVersion: 3, saves: 3, since: expect.any(String), size: expect.any(Number) }),
      { version: 5, size: expect.any(Number) },
      expect.objectContaining({ version: 6, autosave: true, replacedVersion: null, saves: 1 }),
    ]);
  });
});
