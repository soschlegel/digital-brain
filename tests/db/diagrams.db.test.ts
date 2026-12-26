import { describe, expect, it } from "vitest";

import type { Actor } from "@/lib/access/types";
import { actorFromApiKey, createApiKey } from "@/lib/auth/api-keys";
import { EMPTY_EXCALIDRAW_SCENE } from "@/lib/diagrams/content";
import {
  createDiagram,
  deleteDiagram,
  getDiagram,
  getDiagramPreview,
  getDiagramVersion,
  pageDiagrams,
  listDiagramVersions,
  moveDiagram,
  renameDiagram,
  restoreDiagramVersion,
  updateDiagramContent,
} from "@/lib/diagrams/service";
import { AccessDeniedError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { setTopicMember } from "@/lib/projects/service";

import { hasTestDb, makeProject, makeUser } from "./helpers";

/** Kleinstes gültiges PNG (1×1). */
const PNG_1x1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

describe.skipIf(!hasTestDb)("lib/diagrams mit Datenbank", () => {
  it("anlegen, ändern (Versionen), identisch → keine Version, wiederherstellen", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const d = await createDiagram(actor, { projectId: project.id, title: "Ablauf", kind: "MERMAID", template: "sequence" });
    expect(d.version).toBe(1);

    const first = await getDiagram(actor, d.id);
    expect(first.content).toMatch(/^sequenceDiagram/);
    expect(first.canEdit).toBe(true);

    const r1 = await updateDiagramContent(actor, d.id, { content: "flowchart TD\r\n  A --> B", baseVersion: 1 });
    expect(r1).toEqual({ version: 2, changed: true, coalesced: false });
    // Zeilenenden normalisiert → gleicher Inhalt, keine neue Version
    const same = await updateDiagramContent(actor, d.id, { content: "flowchart TD\n  A --> B", baseVersion: 2 });
    expect(same).toEqual({ version: 2, changed: false, coalesced: false });

    // Veraltete Basis → Konflikt
    await expect(updateDiagramContent(actor, d.id, { content: "flowchart LR\n  X --> Y", baseVersion: 1 })).rejects.toBeInstanceOf(ConflictError);

    await updateDiagramContent(actor, d.id, { content: "flowchart LR\n  X --> Y" });
    const versions = await listDiagramVersions(actor, d.id);
    expect(versions.map((v) => v.version)).toEqual([3, 2, 1]);
    expect(versions[0].author?.id).toBe(user.id);
    expect((await getDiagramVersion(actor, d.id, 2)).content).toBe("flowchart TD\n  A --> B");

    const restored = await restoreDiagramVersion(actor, d.id, 2);
    expect(restored).toEqual({ version: 4, changed: true });
    expect((await getDiagram(actor, d.id)).content).toBe("flowchart TD\n  A --> B");
    expect((await listDiagramVersions(actor, d.id)).length).toBe(4);
    // Wiederherstellen des aktuellen Inhalts → nichts
    expect(await restoreDiagramVersion(actor, d.id, 4)).toEqual({ version: 4, changed: false });

    const logs = await prisma.auditLog.findMany({ where: { entityId: d.id }, orderBy: { createdAt: "asc" } });
    expect(logs.map((l) => l.action)).toEqual(["diagram.create", "diagram.update", "diagram.update", "diagram.restore"]);
  });

  it("Excalidraw: Szene wird geprüft, AppState reduziert, Vorschau gespeichert und verworfen", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id);
    const d = await createDiagram(actor, { projectId: project.id, title: "Skizze", kind: "EXCALIDRAW" });
    expect((await getDiagram(actor, d.id)).content).toBe(EMPTY_EXCALIDRAW_SCENE);

    await expect(updateDiagramContent(actor, d.id, { content: "kein json" })).rejects.toBeInstanceOf(ValidationError);
    await expect(updateDiagramContent(actor, d.id, { content: JSON.stringify({ type: "other", elements: [] }) })).rejects.toBeInstanceOf(
      ValidationError,
    );

    const scene = {
      type: "excalidraw",
      version: 2,
      elements: [{ id: "r1", type: "rectangle", x: 1, y: 2 }],
      appState: { viewBackgroundColor: "#fff", selectedElementIds: { r1: true }, collaborators: [] },
      files: {},
    };
    await updateDiagramContent(actor, d.id, { content: JSON.stringify(scene), previewPng: PNG_1x1 });
    const saved = JSON.parse((await getDiagram(actor, d.id)).content);
    expect(saved.appState).toEqual({ viewBackgroundColor: "#fff" });
    expect(saved.elements[0]).toMatchObject({ id: "r1", x: 1 });
    expect(await getDiagramPreview(actor, d.id)).toEqual(new Uint8Array(PNG_1x1));
    expect((await pageDiagrams(actor, { projectId: project.id })).items[0].hasPreview).toBe(true);

    await expect(
      updateDiagramContent(actor, d.id, { content: JSON.stringify({ ...scene, elements: [] }), previewPng: Buffer.from("<svg/>") }),
    ).rejects.toBeInstanceOf(ValidationError);

    await restoreDiagramVersion(actor, d.id, 1);
    expect(await getDiagramPreview(actor, d.id)).toBeNull();
  });

  it("VIEWER liest, kann aber nichts ändern", async () => {
    const { user: owner, actor: ownerActor } = await makeUser();
    const { actor: viewer } = await makeUser();
    const project = await makeProject(owner.id, ["a"]);
    await prisma.projectMember.create({ data: { projectId: project.id, userId: viewer.userId, role: "VIEWER" } });
    const d = await createDiagram(ownerActor, { projectId: project.id, title: "X", kind: "MERMAID" });

    const seen = await getDiagram(viewer, d.id);
    expect(seen.canEdit).toBe(false);
    expect((await pageDiagrams(viewer, { projectId: project.id })).items).toHaveLength(1);
    await expect(updateDiagramContent(viewer, d.id, { content: "flowchart TD\n A" })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(renameDiagram(viewer, d.id, "Y")).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(deleteDiagram(viewer, d.id)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(restoreDiagramVersion(viewer, d.id, 1)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(moveDiagram(viewer, d.id, project.topics[0].id)).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(createDiagram(viewer, { projectId: project.id, title: "n", kind: "MERMAID" })).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("Topic-Rolle NONE sieht nichts", async () => {
    const { user: owner, actor: ownerActor } = await makeUser();
    const { actor: other } = await makeUser();
    const project = await makeProject(owner.id, ["offen", "zu"]);
    const [offen, zu] = project.topics;
    await prisma.projectMember.create({ data: { projectId: project.id, userId: other.userId, role: "EDITOR" } });
    await setTopicMember(ownerActor, zu.id, other.userId, "NONE");
    const hidden = await createDiagram(ownerActor, { projectId: project.id, topicId: zu.id, title: "geheim", kind: "MERMAID" });
    const open = await createDiagram(ownerActor, { projectId: project.id, topicId: offen.id, title: "offen", kind: "MERMAID" });

    await expect(pageDiagrams(other, { projectId: project.id, topicId: zu.id })).rejects.toBeInstanceOf(NotFoundError);
    await expect(getDiagram(other, hidden.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(listDiagramVersions(other, hidden.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(updateDiagramContent(other, hidden.id, { content: "x" })).rejects.toBeInstanceOf(NotFoundError);
    // Ins gesperrte Topic verschieben geht auch nicht
    await expect(moveDiagram(other, open.id, zu.id)).rejects.toBeInstanceOf(NotFoundError);
    expect((await getDiagram(other, open.id)).canEdit).toBe(true);
  });

  it("API-Key mit READ liest, schreibt aber nicht; WRITE schreibt", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id, ["a"]);
    const d = await createDiagram(actor, { projectId: project.id, topicId: project.topics[0].id, title: "K", kind: "MERMAID" });

    const read = await createApiKey(actor, { name: "r", expiresAt: null, scopes: [{ projectId: project.id, access: "READ" }] });
    const readActor = (await actorFromApiKey(read.secret)) as Actor;
    expect((await getDiagram(readActor, d.id)).title).toBe("K");
    await expect(updateDiagramContent(readActor, d.id, { content: "flowchart TD\n A" })).rejects.toBeInstanceOf(AccessDeniedError);
    await expect(createDiagram(readActor, { projectId: project.id, title: "n", kind: "MERMAID" })).rejects.toBeInstanceOf(AccessDeniedError);

    const write = await createApiKey(actor, { name: "w", expiresAt: null, scopes: [{ projectId: project.id, access: "WRITE" }] });
    const writeActor = (await actorFromApiKey(write.secret)) as Actor;
    await updateDiagramContent(writeActor, d.id, { content: "flowchart TD\n A" });
    const log = await prisma.auditLog.findFirstOrThrow({ where: { entityId: d.id, action: "diagram.update" } });
    expect(log.channel).toBe("API_KEY");
    expect(log.apiKeyId).toBe(write.id);
  });

  it("umbenennen, verschieben (nur im Projekt), löschen", async () => {
    const { user, actor } = await makeUser();
    const project = await makeProject(user.id, ["a", "b"]);
    const otherProject = await makeProject(user.id, ["c"]);
    const [a, b] = project.topics;
    const d = await createDiagram(actor, { projectId: project.id, topicId: a.id, title: "Alt", kind: "MERMAID" });

    await renameDiagram(actor, d.id, "  Neu  ");
    expect((await getDiagram(actor, d.id)).title).toBe("Neu");
    expect((await listDiagramVersions(actor, d.id)).length).toBe(1);

    await moveDiagram(actor, d.id, b.id);
    expect((await pageDiagrams(actor, { projectId: project.id, topicId: a.id })).items).toHaveLength(0);
    expect((await pageDiagrams(actor, { projectId: project.id, topicId: b.id })).items.map((x) => x.id)).toEqual([d.id]);
    await moveDiagram(actor, d.id, null);
    expect((await pageDiagrams(actor, { projectId: project.id })).items.map((x) => x.id)).toEqual([d.id]);
    await expect(moveDiagram(actor, d.id, otherProject.topics[0].id)).rejects.toBeInstanceOf(NotFoundError);

    await deleteDiagram(actor, d.id);
    await expect(getDiagram(actor, d.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await prisma.diagramVersion.count({ where: { diagramId: d.id } })).toBe(0);
  });
});
